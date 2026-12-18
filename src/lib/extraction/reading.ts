// A view of the saved pages that the extraction rules read from: lines with their place, "label: value" pairs,
// and tables joined across pages.
import type { Line, StoredPage, Table } from "@/lib/processing/contract";
import { readNumber } from "./decimal";
import type { Field, Source } from "./schema";
import { DATE_LABEL, GSTIN, GSTIN_LABEL, NUMBER_LABEL, ORIGINAL_LABEL, readDate, totalKind } from "./vocabulary";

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

// Labels that may stand alone on a line with their value somewhere else on the same row. Each kind of label accepts
// only values of its own shape, so a label never takes a neighbouring label, a heading or the wrong kind of value.
const REGISTRATION_LABEL = /\blegal name\b|\btrade name\b|^(?:registration )?status$|\bconstitution\b/i;
const looksLikeCode = (value: string) => value.length <= 40 && /\d/.test(value) && /^[A-Z0-9][A-Z0-9/_.-]*$/i.test(value) && !readDate(value);
function fits(label: string, value: string) {
  const text = value.trim();
  if (!text || KNOWN_LABEL(text) || REGISTRATION_LABEL.test(text.replace(/:$/, ""))) return false;
  if (GSTIN_LABEL.test(label)) return GSTIN.test(text.toUpperCase());
  if (DATE_LABEL.test(label)) return readDate(text) !== null;
  if (NUMBER_LABEL.test(label) || ORIGINAL_LABEL.test(label)) return looksLikeCode(text);
  if (totalKind(label)) return readNumber(text) !== null;
  if (REGISTRATION_LABEL.test(label)) return /\p{L}{2}/u.test(text) && text.length <= 120 && readNumber(text) === null && !GSTIN.test(text.toUpperCase());
  return false;
}
const standalone = (text: string) => {
  const label = text.trim().replace(/\s*[:：]$/, "");
  return label.length >= 2 && label.length <= 60 && !label.includes("\t") && (KNOWN_LABEL(label) || REGISTRATION_LABEL.test(label)) ? label : null;
};

/**
 * A label alone on its line, paired with the nearest line to its right on the same row: a certificate or an invoice
 * header printed as a label column and a value column far apart, which the page reads as two blocks. Table lines are
 * left to the table rules. Used only for labels no other rule paired, and only when the value has the label's shape.
 */
function rowPairs(pages: StoredPage[], taken: Set<string>): Pair[] {
  const pairs: Pair[] = [];
  for (const page of pages) {
    const inTable = new Set(page.content.blocks.filter((block) => block.kind === "table")
      .flatMap((block) => Array.from({ length: block.to - block.from + 1 }, (_, at) => block.from + at)));
    const lines = page.content.lines.map((line, at) => ({ line, number: at + 1 }))
      .filter(({ line, number }) => line.box && !line.illegible && !inTable.has(number));
    for (const { line, number } of lines) {
      const label = standalone(line.text);
      if (!label || taken.has(`${page.page}:${number}`)) continue;
      const [x, y, w, h] = line.box!;
      // The nearest line that starts to the right and shares most of the row's height.
      const beside = lines.filter(({ line: other, number: n }) => {
        const [ox, oy, , oh] = other.box!;
        const overlap = Math.min(y + h, oy + oh) - Math.max(y, oy);
        return n !== number && ox >= x + w && ox - (x + w) <= 0.7 && overlap >= 0.6 * Math.min(h, oh);
      }).sort((a, b) => a.line.box![0] - b.line.box![0])[0];
      if (!beside || !fits(label, beside.line.text)) continue;
      const block = page.content.blocks.find((item) => item.from <= number && number <= item.to);
      pairs.push({ label, value: beside.line.text.trim(), source: sourceOf(page, beside.number), review: Boolean(line.hand || beside.line.hand),
        block: `${page.page}:${block?.id ?? "row"}`, heading: null });
    }
  }
  return pairs;
}

/** Everything printed as a label with a value: "Label: value", "Label   value", or a value under its label. */
export function labelledValues(blocks: TextBlock[], tables: PlacedTable[], pages: StoredPage[] = []): Pair[] {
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
  // A two-column table is a list of labels and values too, as are totals printed inside a larger table, and a known
  // label beside a value of its shape ("Invoice Date | 14-11-2026" read as a row of a three-column table).
  for (const placed of tables) {
    placed.table.rows.forEach((row, at) => {
      const filled = row.cells.filter((cell): cell is string => cell !== null);
      const label = filled[0]?.replace(/:$/, "") ?? "";
      if (filled.length !== 2 || (placed.table.columns.length > 2 && !totalKind(label) && !(KNOWN_LABEL(label) && fits(label, filled[1]!)))) return;
      pairs.push({ label, value: filled[1]!, source: placed.source(at), review: Boolean(placed.table.hand), block: `${placed.page}:${placed.table.id}`, heading: placed.table.columns[0] ?? null });
    });
    // The same in a table's heading line, which is not one of its rows ("TAX INVOICE | Invoice No. | TW/INV/0457").
    const header = placed.table.header === null ? null : placed.lines[placed.table.header - 1];
    const cells = header?.text.split("\t").map((cell) => cell.trim()).filter(Boolean) ?? [];
    cells.forEach((cell, index) => {
      const label = cell.replace(/:$/, "");
      const value = cells[index + 1];
      if (value && KNOWN_LABEL(label) && !totalKind(label) && fits(label, value)) {
        const page = pages.find((item) => item.page === placed.page);
        if (page) pairs.push({ label, value, source: sourceOf(page, placed.table.header!), review: Boolean(placed.table.hand), block: `${placed.page}:${placed.table.id}`, heading: null });
      }
    });
  }
  const taken = new Set(pairs.map(({ source }) => `${source.page}:${source.line}`));
  return [...pairs, ...rowPairs(pages, taken)];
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
