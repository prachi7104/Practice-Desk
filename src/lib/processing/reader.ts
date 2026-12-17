// Decides how each page is read. Text a PDF already holds is taken from it exactly, with no model. Pages and
// parts of pages that exist only as pictures are drawn and sent to a model.
import "server-only";
import { createHash } from "node:crypto";
import { PAGE_VERSION, ProcessingError, type Box, type ExtractedPage, type OpenDocument, type PageContent, type PageWarning } from "./contract";
import type { Look } from "./gemini";
import { decode, forModel, guessTurn, inspect, recordedTurn, turn as turned, uncovered, type Picture, type Turn } from "./image";
import { buildPage, type Item } from "./layout";
import { openPdf, type PdfPage } from "./pdf";
import { merge, toContent, type Answer } from "./vision";

export type Model = { name: string; look: Look };
export type Reader = { open(file: { bytes: Uint8Array; mediaType: string }, options: { maxPages: number; model: () => Model }): Promise<OpenDocument> };

const DIGITAL = "pdfjs-layout/2";
const DRAW_EDGE = 2200;
/** Fewer dark pixels than this is an empty page with specks of dust. */
const NO_INK = 0.0004;
const EMPTY: PageContent = { version: PAGE_VERSION, lines: [], blocks: [], tables: [] };

export const reader: Reader = {
  async open({ bytes, mediaType }, { maxPages, model }) {
    const ask = createAsker(model);
    if (mediaType !== "application/pdf") {
      const picture = await decode(bytes);
      return {
        pageCount: 1,
        readPage: (page, until) => readPicture(picture, recordedTurn(bytes), page, until, ask),
        close: async () => undefined,
      };
    }
    const pdf = await openPdf(bytes, maxPages);
    return { pageCount: pdf.pageCount, close: pdf.close, readPage: (number, until) => pdf.page(number, (page) => readPdfPage(page, number, until, ask)) };
  },
};

async function readPdfPage(page: PdfPage, number: number, until: number, ask: Asker): Promise<ExtractedPage> {
  const covered = page.pictures.some(([, , w, h]) => w * h > 0.8);
  const onlyDrawn = page.items.length === 0 && (page.pictures.length > 0 || page.notes.length > 0 || page.drawn);
  // A hidden layer of recognised text under a scan came from some other program and may be wrong.
  if (page.unreliableText || onlyDrawn || (page.hiddenText && covered)) {
    const result = await readPicture(await page.render(DRAW_EDGE), 0, number, until, ask);
    return { ...result, ...upright(page, result.rotation), warnings: [...result.warnings, ...signature(page)] };
  }
  const { items, rotation, width, height } = uprightItems(page);
  const base = { width, height, rotation };
  const content = buildPage(items, width, height);
  const warnings: PageWarning[] = items.length === 0 ? [{ code: "blank_page" }, ...signature(page)] : signature(page);

  const parts = await worthReading(page);
  if (parts.length === 0) return { ...base, method: "text", extractor: DIGITAL, content, warnings };
  let merged = content;
  for (const { box, picture } of parts) {
    const { answer, turn, warnings: found } = await ask(picture, guessTurn(picture), number, until);
    const read = toContent(answer, box, turn);
    if (read.content.lines.length === 0) warnings.push({ code: "picture_skipped", box: rotation ? null : box });
    merged = merge(merged, rotation ? withoutBoxes(read.content) : read.content);
    warnings.push(...read.warnings, ...found);
  }
  return { ...base, method: "mixed", extractor: `${DIGITAL} + ${ask.model()}`, content: merged, warnings };
}

/**
 * The parts of a page that are pictures and might say something. Size alone decides nothing: a small stamp can
 * matter. Hairlines, flat areas and empty frames cannot hold text. Pictures that touch are read as one.
 */
async function worthReading(page: PdfPage): Promise<{ box: Box; picture: Picture }[]> {
  const groups: Box[] = [];
  for (const box of [...page.pictures, ...page.notes]) {
    if (box[2] * page.width < 6 || box[3] * page.height < 6) continue;
    let joined = box;
    for (let at = 0; at < groups.length; at += 1) if (touches(joined, groups[at]!)) { joined = union(joined, groups.splice(at, 1)[0]!); at = -1; }
    groups.push(joined);
  }
  // Many separate pictures are read together, because each picture costs a call.
  const areas = groups.length > 3 ? [groups.reduce(union)] : groups;
  const parts = [];
  for (const box of areas) {
    const picture = await page.render(DRAW_EDGE, box);
    if (inspect(picture).ink >= NO_INK * 5) parts.push({ box, picture });
  }
  return parts;
}
const touches = (a: Box, b: Box) => a[0] <= b[0] + b[2] + 0.01 && b[0] <= a[0] + a[2] + 0.01 && a[1] <= b[1] + b[3] + 0.01 && b[1] <= a[1] + a[3] + 0.01;
const union = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
};

/** Reads a whole page that is a picture. `recorded` is a turn the camera noted in the file. */
async function readPicture(original: Picture, recorded: Turn, page: number, until: number, ask: Asker): Promise<ExtractedPage> {
  const picture = turned(original, recorded);
  const guess = guessTurn(picture);
  const common = { method: "vision" as const, extractor: ask.model() };
  if (guess.ink < NO_INK) return { ...common, extractor: DIGITAL, method: "text", width: picture.width, height: picture.height, rotation: recorded, content: EMPTY, warnings: [{ code: "blank_page" }] };
  const { answer, turn, warnings } = await ask(picture, guess, page, until);
  const { content, warnings: found } = toContent(answer);
  // Nothing found although the marks are arranged in lines: a poor answer, which may be better next time. Without
  // such lines it may be a drawing or a photo, so the page is kept and everything on it is pointed out below.
  if (content.lines.length === 0 && guess.certain) throw new ProcessingError("transient", "model_bad_response", { page });
  const rotation = ((recorded + turn) % 360) as Turn;
  const [width, height] = turn % 180 ? [picture.height, picture.width] : [picture.width, picture.height];
  const boxes = [...content.lines, ...content.tables].map(({ box }) => box).filter((box) => box !== null);
  const missed = uncovered(turned(picture, turn), boxes).map((box) => ({ code: "unread_area" as const, box }));
  return { ...common, width, height, rotation, content, warnings: [...found, ...warnings, ...missed] };
}

type Asked = { answer: Answer; turn: Turn; warnings: PageWarning[] };
type Asker = ((picture: Picture, guess: { turn: Turn; certain: boolean }, page: number, until: number) => Promise<Asked>) & { model(): string };

/**
 * Asks about a picture the right way up. If the model says the page is still turned, one more attempt is made
 * and kept only if the model then agrees. The model does not get to choose the direction when the lines of
 * text already show it: models report that a page is turned more reliably than which way.
 */
function createAsker(model: () => Model): Asker {
  const answered = new Map<string, Asked>(); // the same logo on every page is asked about once
  const ask = async (picture: Picture, guess: { turn: Turn; certain: boolean }, page: number, until: number): Promise<Asked> => {
    const look = async (turn: Turn) => model().look(await forModel(turned(picture, turn)), page, until);
    const key = createHash("sha1").update(picture.data()).digest("hex");
    const before = answered.get(key);
    if (before) return before;
    const first = await look(guess.turn);
    let result: Asked = { answer: first, turn: guess.turn, warnings: [] };
    if (first.turn !== "0") {
      const other = ((guess.turn + (guess.certain ? 180 : Number(first.turn))) % 360) as Turn;
      const second = await look(other);
      result = second.turn === "0" ? { answer: second, turn: other, warnings: [] } : { ...result, warnings: [{ code: "orientation_unsure" }] };
    }
    answered.set(key, result);
    return result;
  };
  return Object.assign(ask, { model: () => `${model().name}/1` });
}

const signature = (page: PdfPage): PageWarning[] => (page.signed ? [{ code: "signature_not_read" }] : []);
const upright = ({ width, height }: PdfPage, rotation: Turn) => (rotation % 180 ? { width: height, height: width } : { width, height });
const withoutBoxes = (content: PageContent): PageContent => ({
  ...content, lines: content.lines.map((line) => ({ ...line, box: null })),
  tables: content.tables.map((table) => ({ ...table, box: null, rows: table.rows.map((row) => ({ ...row, box: null })) })),
});

/** Some PDFs print a whole page sideways without saying so. Most of its text then runs in one other direction. */
function uprightItems({ items, width, height }: PdfPage): { items: Item[]; rotation: Turn; width: number; height: number } {
  const weight = new Map<number, number>();
  for (const { angle = 0, text } of items) {
    const quarter = ((Math.round(angle / 90) * 90 + 360) % 360);
    if (Math.abs(((angle - quarter + 540) % 360) - 180) < 1.5) weight.set(quarter, (weight.get(quarter) ?? 0) + text.length);
  }
  const total = [...weight.values()].reduce((sum, value) => sum + value, 0);
  const angle = [90, 180, 270].find((quarter) => (weight.get(quarter) ?? 0) > total * 0.8);
  if (!angle) return { items, rotation: 0, width, height };
  const rotation = (360 - angle) as Turn;
  const move = (x: number, y: number) => (rotation === 90 ? [height - y, x] : rotation === 180 ? [width - x, height - y] : [y, width - x]);
  return {
    rotation, ...(rotation === 180 ? { width, height } : { width: height, height: width }),
    items: items.map((item) => {
      const [x, y] = move(item.x, item.y + item.height);
      return { ...item, x: x!, y: y! - item.height, angle: (((item.angle ?? 0) + rotation + 540) % 360) - 180 };
    }),
  };
}

