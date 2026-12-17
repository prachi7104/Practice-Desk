// A view of the saved pages that the extraction rules read from: lines with their place, "label: value" pairs,
// and tables joined across pages.
import type { Line, StoredPage, Table } from "@/lib/processing/contract";
import { readNumber } from "./decimal";
import type { Field, Source } from "./schema";
import { DATE_LABEL, GSTIN_LABEL, NUMBER_LABEL, ORIGINAL_LABEL, totalKind } from "./vocabulary";

export type Pair = { label: string; value: string; source: Source; review: boolean; block: string; heading: string | null };
export type TextBlock = { id: string; kind: string; heading: string | null; lines: { text: string; source: Source; line: Line }[] };
export type PlacedTable = { page: number; table: Table; source: (row: number) => Source; lines: Line[] };

const MAX_VALUE = 300;
export const clip = (text: string, length = MAX_VALUE) => (text.length > length ? `${text.slice(0, length - 1).toWellFormed()}…` : text);

export function sourceOf(page: StoredPage, number: number): Source {
  const line = page.content.lines[number - 1]!;
  return { page: page.page, line: number, box: line.box, ...(line.approx && { approx: true as const }), text: clip(line.text.replaceAll("\t", "  ")) };
}

export const field = (value: string, source: Source, review = false): Field => ({ value: clip(value.trim(), 500), review, source });

/** Text blocks in reading order, each with the heading directly above it. */
export function textBlocks(pages: StoredPage[]): TextBlock[] {
  return pages.flatMap((page) => {
    let heading: string | null = null;
    return page.content.blocks.flatMap((block): TextBlock[] => {
      if (block.kind === "table") { heading = null; return []; }
      const lines = page.content.lines.slice(block.from - 1, block.to).map((line, at) => ({ text: line.text, line, source: sourceOf(page, block.from + at) }));
      const own = heading;
      heading = block.kind === "heading" ? lines[0]!.text : null;
      return [{ id: `${page.page}:${block.id}`, kind: block.kind, heading: own, lines }];
    });
  });
}

const KNOWN_LABEL = (text: string) => NUMBER_LABEL.test(text) || DATE_LABEL.test(text) || GSTIN_LABEL.test(text) || ORIGINAL_LABEL.test(text) || totalKind(text) !== null;

/** Everything printed as a label with a value: "Label: value", "Label   value", or a value under its label. */
export function labelledValues(blocks: TextBlock[], tables: PlacedTable[]): Pair[] {
  const pairs: Pair[] = [];
  for (const block of blocks) {
    block.lines.forEach(({ text, source, line }, at) => {
      if (line.illegible) return;
      const push = (label: string, value: string, from = source) => {
        const clean = label.trim().replace(/\s*[:：]$/, "");
        if (clean && clean.length <= 60 && value.trim()) pairs.push({ label: clean, value: value.trim(), source: from, review: Boolean(line.hand), block: block.id, heading: block.heading });
      };
      const pieces = text.split(/\t| \| /).map((piece) => piece.trim()).filter(Boolean);
      for (let index = 0; index < pieces.length; index += 1) {
        const piece = pieces[index]!;
        const next = pieces[index + 1];
        const colon = /^([^:]{1,60}):\s*(\S.*)$/.exec(piece);
        if (colon) push(colon[1]!, colon[2]!);
        else if (next && !/^[^:]{1,60}:\s/.test(next) && (/:$/.test(piece) || KNOWN_LABEL(piece))) { push(piece, next); index += 1; }
        else if (!next && /:$/.test(piece) && block.lines[at + 1]) push(piece, block.lines[at + 1]!.text, block.lines[at + 1]!.source);
        else {
          // No colon at all: "Invoice No. AB-12" or "Subtotal INR 300.00".
          const words = /^(.{2,60}?)\s+(\S*\d\S*(?:\s\S*\d\S*){0,2}|(?:[A-Z]{3}|Rs\.?)\s\S*\d\S*)$/.exec(piece);
          if (words && (NUMBER_LABEL.test(words[1]!) || DATE_LABEL.test(words[1]!) || GSTIN_LABEL.test(words[1]!) || (totalKind(words[1]!) && readNumber(words[2]!)))) push(words[1]!, words[2]!);
        }
      }
    });
  }
  // A two-column table is a list of labels and values too, as are totals printed inside a larger table.
  for (const placed of tables) {
    placed.table.rows.forEach((row, at) => {
      const filled = row.cells.filter((cell): cell is string => cell !== null);
      if (filled.length !== 2 || (placed.table.columns.length > 2 && !totalKind(filled[0]!))) return;
      pairs.push({ label: filled[0]!.replace(/:$/, ""), value: filled[1]!, source: placed.source(at), review: Boolean(placed.table.hand), block: `${placed.page}:${placed.table.id}`, heading: placed.table.columns[0] ?? null });
    });
  }
  return pairs;
}

/** Every table with its place. One that continues without a heading takes the heading of the table before it. */
export function placedTables(pages: StoredPage[]): PlacedTable[] {
  const found: PlacedTable[] = [];
  for (const page of pages) {
    for (const table of page.content.tables) {
      const previous = found.at(-1);
      const continues = table.header === null && previous && previous.page === page.page - 1 && previous.table.columns.length === table.columns.length;
      const known = continues ? { ...table, columns: previous.table.columns } : table;
      found.push({
        page: page.page, table: known, lines: page.content.lines,
        source: (row) => { const { line, box } = table.rows[row]!; return { ...sourceOf(page, line), box, ...(table.approx && { approx: true as const }) }; },
      });
    }
  }
  return found;
}
