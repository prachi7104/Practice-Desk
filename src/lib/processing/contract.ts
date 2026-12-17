// The boundary between the job runner and whatever reads a document. The runner owns leases, checkpoints,
// retries and publishing; a reader knows nothing about any of them.
import { z } from "zod";

/** Raise this when the meaning of PageContent changes. Pages saved under another version are read again. */
export const PAGE_VERSION = 2;

/** Left, top, width and height as fractions of the page, as it is displayed upright. */
export type Box = [x: number, y: number, width: number, height: number];
const fraction = z.number().min(0).max(1);
const box = z.tuple([fraction, fraction, fraction, fraction]);
const text = z.string().max(50_000);
const lineNumber = z.number().int().positive();

/**
 * One page. `lines` is the transcription in reading order; blocks and tables point into it, counting from 1,
 * so a citation needs only a page and a line. `approx` marks a box a model estimated rather than one the PDF states.
 */
export const pageContentSchema = z.strictObject({
  version: z.literal(PAGE_VERSION),
  lines: z.array(z.strictObject({
    text,
    box: box.nullable(),
    approx: z.literal(true).optional(),
    hand: z.literal(true).optional(), // handwriting, or a note laid over the page at an angle
    illegible: z.literal(true).optional(),
  })),
  blocks: z.array(z.strictObject({
    id: z.string(),
    kind: z.enum(["title", "heading", "text", "table", "note"]),
    from: lineNumber,
    to: lineNumber,
  })),
  tables: z.array(z.strictObject({
    id: z.string(),
    box: box.nullable(),
    approx: z.literal(true).optional(),
    hand: z.literal(true).optional(),
    header: lineNumber.nullable(), // null when the page continues a table without repeating its heading
    columns: z.array(text),
    rows: z.array(z.strictObject({
      line: lineNumber,
      box: box.nullable(),
      cells: z.array(text.nullable()), // null means nothing was there, which is not the same as zero
      boxes: z.array(box.nullable()).optional(),
    })),
  })),
});
export type PageContent = z.infer<typeof pageContentSchema>;
export type Line = PageContent["lines"][number];
export type Block = PageContent["blocks"][number];
export type Table = PageContent["tables"][number];

export type PageWarning = {
  code: "blank_page" | "signature_not_read" | "unread_area" | "box_dropped" | "orientation_unsure" | "picture_skipped";
  line?: number;
  box?: Box | null;
};

export type ExtractedPage = {
  /** `text` came from the PDF itself, `vision` from a model, `mixed` from both. */
  method: "text" | "vision" | "mixed";
  /** Name and version of what produced the page, so old output can be found and redone. */
  extractor: string;
  width: number;
  height: number;
  /** Clockwise turn that makes the original upright. Boxes refer to the upright page. */
  rotation: 0 | 90 | 180 | 270;
  content: PageContent;
  warnings: PageWarning[];
};
export type StoredPage = ExtractedPage & { page: number };

/** Phase 2 stored only lines. They can still be shown; tables and fields need the document read again. */
export function upgradeContent(stored: unknown): { content: PageContent; outdated: boolean } {
  const { version, lines } = stored as { version: number; lines: { text: string; box: Box }[] };
  if (version === PAGE_VERSION) return { content: stored as PageContent, outdated: false };
  return {
    outdated: true,
    content: { version: PAGE_VERSION, lines, tables: [], blocks: lines.length ? [{ id: "b1", kind: "text", from: 1, to: lines.length }] : [] },
  };
}

export interface OpenDocument {
  readonly pageCount: number;
  /** `until` is when the worker must stop: do not start work that cannot finish by then. */
  readPage(page: number, until: number): Promise<ExtractedPage>;
  close(): Promise<void>;
}

/** Passages name one page and a range of lines. */
export type Passage = {
  seq: number; page: number; line_start: number; line_end: number;
  kind: "text" | "clause" | "rows" | "annotation" | "fact"; section: string | null; text: string;
};

/**
 * permanent  the file itself is the problem; trying again cannot help
 * transient  something broke that may work next time; uses up an attempt
 * deferred   a provider asked us to wait; does not use up an attempt
 */
export type FailureKind = "permanent" | "transient" | "deferred";

export class ProcessingError extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly code: string,
    readonly details: { page?: number; waitSeconds?: number } = {},
  ) {
    super(code);
    this.name = "ProcessingError";
  }
}

/** Another worker owns the job now, so this one must stop without writing anything. */
export class LeaseLostError extends Error {
  override readonly name = "LeaseLostError";
}

/** The next step might not finish before Vercel stops the function. The job goes back in the queue. */
export class OutOfTimeError extends Error {
  override readonly name = "OutOfTimeError";
}

/** Gives up waiting after `ms`. It cannot interrupt code that never pauses; the job's lease covers that. */
export async function withTimeout<T>(work: Promise<T>, ms: number, failure: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(failure()), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}
