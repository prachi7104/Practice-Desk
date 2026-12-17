import "server-only";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { storableText } from "@/lib/text";
import { ProcessingError, type Box, type ExtractedPage, type Extractor, type Line, type PageWarning } from "./contract";

const NAME = "pdfjs-text/1";
/** A picture this large may hold content the text layer does not mention, such as a scanned annotation. */
const LARGE_IMAGE = 0.25;
/** About an A4 page at 600 dpi. Decoding anything larger could exhaust the function's memory. */
const MAX_IMAGE_PIXELS = 40_000_000;
/** Smaller pictures are usually logos. They are reported, not treated as a failure. */
const NOTICEABLE_IMAGE = 0.01;

type Matrix = [number, number, number, number, number, number];
type Refusal = "vision_not_available" | "unread_content" | "pdf_damaged";
type Item = { text: string; x: number; y: number; width: number; height: number };

const load = () => import("pdfjs-dist/legacy/build/pdf.mjs");
const asset = (folder: string) => `${pathToFileURL(path.join(process.cwd(), "node_modules/pdfjs-dist", folder)).href}/`;
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const unit = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 10_000) / 10_000;

/**
 * Reads the text a PDF already contains, page by page, with no model involved. A page it cannot read
 * completely is refused rather than passed on as if it were whole.
 */
export const pdfTextExtractor: Extractor = {
  async open({ bytes, mediaType }, { maxPages }) {
    if (mediaType !== "application/pdf") throw new ProcessingError("permanent", "vision_not_available", { page: 1 });
    const pdfjs = await load();
    const task = pdfjs.getDocument({
      data: new Uint8Array(bytes), // PDF.js takes ownership of the array it is given
      standardFontDataUrl: asset("standard_fonts"), cMapUrl: asset("cmaps"), wasmUrl: asset("wasm"), cMapPacked: true,
      useSystemFonts: false, verbosity: 0, maxImageSize: MAX_IMAGE_PIXELS,
      stopAtErrors: true, // the default skips whatever it cannot decode, without saying so
    });
    let document: PDFDocumentProxy;
    try {
      document = await task.promise;
    } catch (error) {
      await task.destroy();
      throw new ProcessingError("permanent", (error as Error).name === "PasswordException" ? "pdf_encrypted" : "pdf_damaged");
    }
    if (document.numPages > maxPages) {
      await task.destroy();
      throw new ProcessingError("permanent", "too_many_pages");
    }
    return {
      pageCount: document.numPages,
      close: () => task.destroy(),
      async readPage(number) {
        let result: ExtractedPage | Refusal;
        try {
          const page = await document.getPage(number);
          result = await readPage(page, pdfjs.OPS);
          page.cleanup();
        } catch (error) {
          const tooLarge = /Image exceeded maximum/.test((error as Error).message);
          result = tooLarge ? "vision_not_available" : "pdf_damaged";
        }
        if (typeof result === "string") throw new ProcessingError("permanent", result, { page: number });
        return result;
      },
    };
  },
};

/** The page's text, or the reason why some of what it shows is not available as text. */
async function readPage(page: PDFPageProxy, ops: Record<string, number>): Promise<ExtractedPage | Refusal> {
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const [content, operators, annotations] = await Promise.all([page.getTextContent(), page.getOperatorList(), page.getAnnotations()]);

  const items: Item[] = [];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const text = storableText(item.str);
    if (!text.trim()) continue;
    const [, , c, d, x, y] = multiply(viewport.transform as Matrix, item.transform as Matrix);
    const size = Math.hypot(c, d) || item.height || 1;
    items.push({ text, x, y: y - size, width: item.width, height: size });
  }
  const lines = toLines(items, width, height);
  const { images, draws, writes, annotationsWithText } = scanOperators(operators, ops, viewport.transform as Matrix, width, height);
  // Counted before cleaning: fonts without a character map give control, private-use or replacement characters.
  const raw = content.items.map((item) => ("str" in item ? item.str : "")).join("").replace(/\s/g, "");
  const unreadable = (raw.match(/[\p{Cc}\uE000-\uF8FF\uFFFD]/gu)?.length ?? 0) / Math.max(raw.length, 1);
  const blank = lines.length === 0;
  if (unreadable > 0.1 || (blank && writes)) return "unread_content";

  // Form values and notes are drawn on top of the page and are not part of its text.
  const signatures = new Set(annotations.filter(({ fieldType }) => fieldType === "Sig").map(({ id }) => id as string));
  const filled = annotations.some(({ fieldType, fieldValue, hidden }) => fieldType && !hidden && fieldValue?.length > 0 && fieldValue !== "Off");
  if (filled || annotationsWithText.some((id) => !signatures.has(id))) return "unread_content";

  // Added up, because scanners and some PDF writers cut one picture into strips.
  if (images.reduce((sum, [, , w, h]) => sum + w * h, 0) >= LARGE_IMAGE || (blank && draws)) return "vision_not_available";

  const warnings: PageWarning[] = blank ? [{ code: "blank_page" }] : [];
  if (signatures.size > 0) warnings.push({ code: "signature_not_read" });
  for (const box of images) if (box[2] * box[3] >= NOTICEABLE_IMAGE) warnings.push({ code: "image_not_read", box });
  return { method: "text", extractor: NAME, width, height, content: { version: 1, lines }, warnings };
}

/** Groups text on the same baseline, top to bottom. Column detection arrives with table extraction. */
export function toLines(items: Item[], pageWidth: number, pageHeight: number): Line[] {
  const rows: Item[][] = [];
  for (const item of [...items].sort((a, b) => a.y + a.height - (b.y + b.height) || a.x - b.x)) {
    const row = rows.at(-1);
    const first = row?.[0];
    const sameLine = first && Math.abs(first.y + first.height - (item.y + item.height)) <= Math.min(first.height, item.height) * 0.4;
    if (sameLine) row!.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let end = row[0]!.x;
    for (const item of row) {
      const gap = item.x - end;
      // A tab marks a gap wide enough to separate columns.
      if (text) text += gap > item.height * 1.5 ? "\t" : gap > item.height * 0.15 ? " " : "";
      text += item.text;
      end = Math.max(end, item.x + item.width);
    }
    const left = row[0]!.x;
    const top = Math.min(...row.map((item) => item.y));
    const bottom = Math.max(...row.map((item) => item.y + item.height));
    const box: Box = [unit(left / pageWidth), unit(top / pageHeight), unit((end - left) / pageWidth), unit((bottom - top) / pageHeight)];
    return { text: text.replace(/ {2,}/g, " ").trim(), box };
  }).filter((line) => line.text);
}

/** Finds where pictures are drawn, and whether text is shown, by following the page's drawing instructions. */
function scanOperators(list: { fnArray: number[]; argsArray: unknown[] }, ops: Record<string, number>, start: Matrix, width: number, height: number) {
  const pictures = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject]);
  const repeated = new Set([ops.paintImageXObjectRepeat, ops.paintImageMaskXObjectRepeat, ops.paintImageMaskXObjectGroup, ops.paintInlineImageXObjectGroup]);
  const images: Box[] = [];
  const saved: Matrix[] = [];
  let current = start;
  const annotationsWithText: string[] = [];
  let draws = false;
  let writes = false;
  let annotation: string | null = null;
  list.fnArray.forEach((operation, index) => {
    const args = list.argsArray[index] as unknown[] | null;
    if (operation === ops.save) saved.push(current);
    else if (operation === ops.restore) current = saved.pop() ?? current;
    else if (operation === ops.transform) current = multiply(current, args as unknown as Matrix);
    else if (operation === ops.paintFormXObjectBegin) {
      saved.push(current);
      if (args?.[0]) current = multiply(current, Array.from(args[0] as ArrayLike<number>) as Matrix);
    } else if (operation === ops.paintFormXObjectEnd) current = saved.pop() ?? current;
    else if (operation === ops.beginAnnotation) annotation = String(args?.[0]);
    else if (operation === ops.endAnnotation) annotation = null;
    else if (operation === ops.showText) {
      const visible = (args?.[0] as unknown[]).some((glyph) => Boolean((glyph as { unicode?: string } | null)?.unicode?.trim()));
      if (visible && annotation) annotationsWithText.push(annotation);
      writes ||= visible;
    } else if (pictures.has(operation)) {
      draws = true;
      const [a, b, c, d, e, f] = current; // an image fills the unit square of the current transform
      const xs = [e, e + a, e + c, e + a + c];
      const ys = [f, f + b, f + d, f + b + d];
      const [left, right] = [unit(Math.min(...xs) / width), unit(Math.max(...xs) / width)];
      const [top, bottom] = [unit(Math.min(...ys) / height), unit(Math.max(...ys) / height)];
      images.push([left, top, unit(right - left), unit(bottom - top)]);
    } else if (repeated.has(operation) || operation === ops.constructPath || operation === ops.shadingFill) draws = true;
  });
  return { images, draws, writes, annotationsWithText };
}
