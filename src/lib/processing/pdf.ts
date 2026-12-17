import "server-only";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { storableText } from "@/lib/text";
import { LeaseLostError, OutOfTimeError, ProcessingError, type Box } from "./contract";
import { MAX_PIXELS, type Picture } from "./image";
import { toBox, type Item } from "./layout";

/** A page with more text than this is refused while it is being read, before it can fill memory or the database. */
const MAX_CHARACTERS = 50_000;
const MAX_ITEMS = 20_000;
const MAX_SCALE = 4; // 288 dpi

type Matrix = [number, number, number, number, number, number];
const load = () => import("pdfjs-dist/legacy/build/pdf.mjs");
const asset = (folder: string) => `${pathToFileURL(path.join(process.cwd(), "node_modules/pdfjs-dist", folder)).href}/`;
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** What a page holds, before anyone decides how to read it. */
export type PdfPage = {
  width: number;
  height: number;
  items: Item[];
  /** Text is shown, but its characters cannot be trusted or were never given. */
  unreliableText: boolean;
  /** Every character is invisible, as in a scan with a hidden layer of recognised text. */
  hiddenText: boolean;
  pictures: Box[];
  /** Notes and stamps whose words appear only in the drawing. */
  notes: Box[];
  /** Lines and shapes are drawn. On a page without text they may be the text. */
  drawn: boolean;
  signed: boolean;
  /** Draws the page, or part of it, with its long edge about `edge` pixels. */
  render(edge: number, part?: Box): Promise<Picture>;
};

export async function openPdf(bytes: Uint8Array, maxPages: number) {
  const pdfjs = await load();
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes), // PDF.js takes ownership of the array it is given
    standardFontDataUrl: asset("standard_fonts"), cMapUrl: asset("cmaps"), wasmUrl: asset("wasm"), cMapPacked: true,
    useSystemFonts: false, verbosity: 0, maxImageSize: MAX_PIXELS,
    stopAtErrors: true, // the default skips whatever it cannot decode, without saying so
  });
  let document: PDFDocumentProxy;
  try {
    document = await task.promise;
  } catch (error) {
    await task.destroy();
    throw explain(error);
  }
  if (document.numPages > maxPages) {
    await task.destroy();
    throw new ProcessingError("permanent", "too_many_pages");
  }
  return {
    pageCount: document.numPages,
    close: () => task.destroy(),
    async draw(number: number, edge: number): Promise<Picture> {
      const page = await document.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      return drawPart(page, width, height, edge);
    },
    async page<T>(number: number, read: (page: PdfPage) => Promise<T>): Promise<T> {
      let page: PDFPageProxy | undefined;
      try {
        page = await document.getPage(number);
        return await read(await inspectPage(page, pdfjs.OPS));
      } catch (error) {
        throw explain(error, number);
      } finally {
        page?.cleanup();
      }
    },
  };
}

/** Only a fault in the file is final. Anything else, such as running out of memory, may not happen next time. */
function explain(error: unknown, page?: number) {
  const details = page === undefined ? {} : { page };
  if (error instanceof ProcessingError) return new ProcessingError(error.kind, error.code, { ...details, ...error.details });
  const { name = "", message = "", details: inner = "" } = (error ?? {}) as { name?: string; message?: string; details?: string };
  if (error instanceof LeaseLostError || error instanceof OutOfTimeError) return error;
  if (name === "PasswordException") return new ProcessingError("permanent", "pdf_encrypted");
  if (/Image exceeded maximum/.test(message)) return new ProcessingError("permanent", "image_too_large", details);
  // PDF.js passes most faults on under one general name and keeps the original name in the details.
  if (/InvalidPDFException|FormatError|XRef\w*Exception|ParserEOFException|Jpeg|Jbig2|Jpx|Unable to decode|bad XRef|Invalid (?:page|object)|Page dictionary|stopAtErrors/i.test(`${name} ${message} ${inner}`)) {
    return new ProcessingError("permanent", "pdf_damaged", details);
  }
  return new ProcessingError("transient", "reader_failed", details);
}

async function inspectPage(page: PDFPageProxy, ops: Record<string, number>): Promise<PdfPage> {
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const start = viewport.transform as Matrix;
  const { items, unreliable } = await readText(page, start);
  const [operators, annotations] = await Promise.all([page.getOperatorList(), page.getAnnotations()]);
  const shown = followOperators(operators, ops, start, width, height);

  const place = (rect: number[]): Box => {
    const [x0, y0] = multiply(start, [1, 0, 0, 1, rect[0]!, rect[1]!]).slice(4) as [number, number];
    const [x1, y1] = multiply(start, [1, 0, 0, 1, rect[2]!, rect[3]!]).slice(4) as [number, number];
    return toBox(Math.min(x0, x1) / width, Math.min(y0, y1) / height, Math.max(x0, x1) / width, Math.max(y0, y1) / height);
  };
  const notes: Box[] = [];
  let signed = false;
  for (const { id, fieldType, fieldValue, hidden, rect } of annotations) {
    if (fieldType === "Sig") signed = true;
    else if (hidden) continue;
    else if ((fieldType === "Tx" || fieldType === "Ch") && fieldValue?.length > 0) {
      // A filled-in form field holds its own text, so nothing has to be recognised.
      const [x, y, w, h] = place(rect);
      const lines = storableText([fieldValue].flat().join(", ")).split(/\r?\n|\r/).filter((line) => line.trim());
      const size = Math.min((h * height) / Math.max(lines.length, 1), 12) * 0.8;
      lines.forEach((text, at) => items.push({ text, x: x * width + 2, y: y * height + (h * height * (at + 0.5)) / lines.length - size / 2, width: Math.min(w * width, text.length * size * 0.5), height: size }));
    } else if ((fieldType === "Btn" && fieldValue && fieldValue !== "Off") || shown.notesWithText.has(id as string)) notes.push(place(rect));
  }
  return {
    width, height, items, notes, signed, pictures: shown.pictures, drawn: shown.draws,
    unreliableText: unreliable || (items.length === 0 && shown.visibleText),
    hiddenText: items.length > 0 && !shown.visibleText,
    render: (edge, part) => drawPart(page, width, height, edge, part),
  };
}

async function drawPart(page: PDFPageProxy, width: number, height: number, edge: number, [x, y, w, h]: Box = [0, 0, 1, 1]): Promise<Picture> {
  const scale = Math.min(edge / Math.max(w * width, h * height), MAX_SCALE);
  const canvas = createCanvas(Math.max(1, Math.round(w * width * scale)), Math.max(1, Math.round(h * height * scale)));
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport: page.getViewport({ scale, offsetX: -x * width * scale, offsetY: -y * height * scale }),
    background: "#fff",
  }).promise;
  return canvas;
}

/** Streams the text, so a small file that unpacks into an enormous page is stopped early. */
async function readText(page: PDFPageProxy, start: Matrix) {
  const items: Item[] = [];
  let characters = 0, odd = 0;
  const reader = page.streamTextContent().getReader();
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      for (const item of part.value.items as { str?: string; transform: number[]; width: number; height: number }[]) {
        if (item.str === undefined) continue;
        // Counted before cleaning: fonts without a character map give control, private-use or replacement characters.
        const raw = item.str.replace(/\s/g, "");
        characters += item.str.length;
        odd += raw.match(/[\p{Cc}\uE000-\uF8FF\uFFFD]/gu)?.length ?? 0;
        if (characters > MAX_CHARACTERS || items.length > MAX_ITEMS) throw new ProcessingError("permanent", "output_too_large");
        const text = storableText(item.str);
        if (!text.trim()) continue;
        const [a, b, c, d, x, y] = multiply(start, item.transform as Matrix);
        const size = Math.hypot(c, d) || item.height || 1;
        items.push({ text, x, y: y - size, width: item.width, height: size, angle: (Math.atan2(b, a) * 180) / Math.PI });
      }
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  }
  return { items, unreliable: odd / Math.max(characters, 1) > 0.1 };
}

/** Follows the page's drawing instructions to find where pictures are, and which text can be seen. */
function followOperators(list: { fnArray: number[]; argsArray: unknown[] }, ops: Record<string, number>, start: Matrix, width: number, height: number) {
  const paints = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject]);
  const repeats = new Set([ops.paintImageXObjectRepeat, ops.paintImageMaskXObjectRepeat, ops.paintImageMaskXObjectGroup, ops.paintInlineImageXObjectGroup]);
  const INVISIBLE = 3;
  const pictures: Box[] = [];
  const notesWithText = new Set<string>();
  const saved: { matrix: Matrix; mode: number }[] = [];
  let state = { matrix: start, mode: 0 };
  let draws = false, visibleText = false;
  let note: string | null = null;
  const restore = () => { state = saved.pop() ?? state; };
  list.fnArray.forEach((operation, index) => {
    const args = list.argsArray[index] as unknown[] | null;
    if (operation === ops.save) saved.push(state);
    else if (operation === ops.restore || operation === ops.paintFormXObjectEnd) restore();
    else if (operation === ops.transform) state = { ...state, matrix: multiply(state.matrix, args as unknown as Matrix) };
    else if (operation === ops.setTextRenderingMode) state = { ...state, mode: Number(args?.[0]) };
    else if (operation === ops.paintFormXObjectBegin) {
      saved.push(state);
      if (args?.[0]) state = { ...state, matrix: multiply(state.matrix, Array.from(args[0] as ArrayLike<number>) as Matrix) };
    } else if (operation === ops.beginAnnotation) note = String(args?.[0]);
    else if (operation === ops.endAnnotation) note = null;
    else if (operation === ops.showText) {
      const says = (args?.[0] as unknown[]).some((glyph) => Boolean((glyph as { unicode?: string } | null)?.unicode?.trim()));
      if (says && note) notesWithText.add(note);
      visibleText ||= says && !note && state.mode !== INVISIBLE;
    } else if (paints.has(operation)) {
      draws = true;
      const [a, b, c, d, e, f] = state.matrix; // an image fills the unit square of the current transform
      const xs = [e, e + a, e + c, e + a + c], ys = [f, f + b, f + d, f + b + d];
      pictures.push(toBox(Math.min(...xs) / width, Math.min(...ys) / height, Math.max(...xs) / width, Math.max(...ys) / height));
    } else if (repeats.has(operation)) {
      // Tiled pictures do not say simply where they are, so the whole page is looked at.
      draws = true;
      pictures.push([0, 0, 1, 1]);
    } else if (operation === ops.constructPath || operation === ops.shadingFill) draws = true;
  });
  return { pictures, notesWithText, draws, visibleText };
}
