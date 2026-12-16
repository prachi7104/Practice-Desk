// The boundary between the job runner and whatever reads or indexes a document. The runner owns leases,
// checkpoints, retries and publishing; an extractor or indexer knows nothing about any of them.

/** Left, top, width and height as fractions of the page, as it is displayed upright. */
export type Box = [x: number, y: number, width: number, height: number];
export type Line = { text: string; box: Box };

/** Stored in document_pages.content. Add fields under a new version; do not change what these mean. */
export type PageContent = { version: 1; lines: Line[] };
export type PageWarning = { code: "blank_page" | "image_not_read" | "signature_not_read"; box?: Box };

export type ExtractedPage = {
  method: "text" | "vision";
  /** Name and version of what produced the page, so old output can be found and redone. */
  extractor: string;
  width: number;
  height: number;
  content: PageContent;
  warnings: PageWarning[];
};

export interface OpenDocument {
  readonly pageCount: number;
  /** Must give the same output for the same page every time, because a retry may ask again. */
  readPage(page: number): Promise<ExtractedPage>;
  close(): Promise<void>;
}

export interface Extractor {
  /** Throws ProcessingError for a file it cannot read. */
  open(file: { bytes: Uint8Array; mediaType: string }, options: { maxPages: number }): Promise<OpenDocument>;
}

/** Lines are counted from 1 within a page. */
export type Passage = { seq: number; page: number; line_start: number; line_end: number; text: string };

export interface Indexer {
  build(pages: { page: number; content: PageContent }[]): Passage[];
}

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

/** Gives up waiting after `ms`. It cannot interrupt code that never pauses; the job's lease covers that. */
export async function withTimeout<T>(work: Promise<T>, ms: number, failure: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(failure()), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}
