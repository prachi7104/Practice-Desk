// Splits a document into passages to search. Each lies on one page and covers a range of its lines, so it can
// be cited exactly. A passage knows the heading it sits under, and rows of a table carry their column names.
import type { Extraction } from "@/lib/extraction/schema";
import type { Block, Line, PageContent, Passage } from "./contract";

const TARGET = 900; // characters: about a paragraph or a dozen table rows
const ROWS_TARGET = 700;
const MAX_LINE = 4000;
const NUMBERED = /^(?:(?:section|clause|article|schedule|annexure|part)\s+[\dA-Z]+|\d+(?:\.\d+)*)[.):]?\s+/i;

type PageText = { page: number; content: PageContent };

export function buildPassages(pages: PageText[], extraction: Extraction): Passage[] {
  const passages: Passage[] = [];
  const add = (passage: Omit<Passage, "seq">) => passages.push({ seq: passages.length + 1, ...passage, section: passage.section?.slice(0, 300).toWellFormed() || null });
  const running = repeatedLines(pages);
  const seen = new Set<string>();
  /** A running header or footer is kept where it first appears, and left out after that. */
  const isRepeat = (line: Line, page: number) => {
    const key = keyOf(line, page);
    if (!running.has(key)) return false;
    const before = seen.has(key);
    seen.add(key);
    return before;
  };

  /** Headings the next text sits under, outermost first. They carry over from one page to the next. */
  let path: { level: number; text: string }[] = [];
  for (const { page, content } of pages) {
    const waiting: { block: Block; text: string }[] = []; // headings with nothing under them yet
    let open: Omit<Passage, "seq"> | null = null;
    const close = () => { if (open) add(open); open = null; };
    const addLines = (block: Block, kind: Passage["kind"], section: string | null) => {
      for (let number = block.from; number <= block.to; number += 1) {
        const line = content.lines[number - 1]!;
        if (line.illegible || isRepeat(line, page)) continue;
        for (let from = 0; from < line.text.length; from += MAX_LINE) {
          const text = line.text.slice(from, from + MAX_LINE).toWellFormed();
          if (open && open.kind === kind && open.section === section && open.text.length + text.length < TARGET) {
            open.text += `\n${text}`;
            open.line_end = number;
          } else {
            close();
            open = { page, line_start: number, line_end: number, kind, section, text };
          }
        }
      }
    };
    for (const block of content.blocks) {
      const first = content.lines[block.from - 1]!;
      if (block.kind === "heading" && !isRepeat(first, page)) {
        close();
        const text = first.text.replaceAll("\t", " ");
        const numbers = /^\d+(?:\.\d+)*/.exec(text)?.[0].split(".").length;
        const level = numbers ?? (NUMBERED.test(text) ? 1 : path.some(({ level }) => level < 9) ? 9 : 0);
        path = [...path.filter((heading) => heading.level < level), { level, text }];
        waiting.push({ block, text });
        continue;
      }
      const section = path.map(({ text }) => text).join(" › ") || null;
      waiting.length = 0;
      if (block.kind === "note") { close(); addLines(block, "annotation", section); close(); }
      else if (block.kind === "table") { close(); addRows(page, content, block, section, add); }
      else addLines(block, path.some(({ text }) => NUMBERED.test(text)) ? "clause" : "text", section);
    }
    close();
    for (const { block, text } of waiting) add({ page, line_start: block.from, line_end: block.to, kind: "text", section: null, text });
  }
  for (const statement of statements(extraction)) add(statement);
  return passages;
}

/** Whole rows, a few together, always with the names of their columns. */
function addRows(page: number, content: PageContent, block: Block, section: string | null, add: (passage: Omit<Passage, "seq">) => void) {
  const table = content.tables.find(({ rows }) => rows[0] && rows[0].line >= block.from && rows[0].line <= block.to);
  if (!table) return;
  const heading = table.columns.filter(Boolean).join(" | ");
  let open: { from: number; to: number; text: string } | null = null;
  const close = () => { if (open) add({ page, line_start: open.from, line_end: open.to, kind: "rows", section, text: open.text }); };
  for (const { line, cells } of table.rows) {
    const text = cells.map((cell) => cell ?? "").join(" | ").slice(0, MAX_LINE).toWellFormed();
    if (open && open.text.length + text.length < ROWS_TARGET) { open.text += `\n${text}`; open.to = line; }
    else { close(); open = { from: line, to: line, text: heading ? `${heading}\n${text}`.slice(0, MAX_LINE) : text }; }
  }
  close();
}

const keyOf = (line: Line, page: number) => `${line.text.replace(/\d+/g, "#")}|${line.box ? Math.round(line.box[1] * 50) : `p${page}`}`;

/** Headers and footers: the same words, apart from numbers, in the same place on at least three pages. */
function repeatedLines(pages: PageText[]): Set<string> {
  const counts = new Map<string, number>();
  for (const { page, content } of pages) {
    const inTables = new Set(content.tables.flatMap(({ header, rows }) => [header, ...rows.map(({ line }) => line)]));
    const edges = content.lines.filter((line, at) => !inTables.has(at + 1) && line.box && (line.box[1] < 0.12 || line.box[1] > 0.88));
    for (const key of new Set(edges.map((line) => keyOf(line, page)))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= 3 && count > pages.length / 2).map(([key]) => key));
}

/** Short sentences for what the extraction worked out, so a search for a role finds the right name. */
function statements({ type, parties, invoice }: Extraction): Omit<Passage, "seq">[] {
  const kind = type.replaceAll("_", " ");
  const name = invoice?.number.value ? `${kind} ${invoice.number.value}` : kind;
  const found: Omit<Passage, "seq">[] = [];
  const say = (source: { page: number; line: number | null } | null, text: string) => {
    if (source?.line) found.push({ page: source.page, line_start: source.line, line_end: source.line, kind: "fact", section: null, text });
  };
  for (const { role, name: party, gstin } of parties) {
    if (party.value) say(party.source, `The ${role} on this ${name} is ${party.value}${party.review ? " (not labelled, needs checking)" : ""}.`);
    if (gstin.value) say(gstin.source, `The ${role}'s GSTIN on this ${name} is ${gstin.value}${party.value ? ` (${party.value})` : ""}.`);
  }
  if (invoice) {
    const currency = invoice.currency.value ? `${invoice.currency.value} ` : "";
    if (invoice.originalInvoice.value) say(invoice.originalInvoice.source, `This ${name} corrects original invoice ${invoice.originalInvoice.value}.`);
    if (invoice.total.value) say(invoice.total.source, `The printed total of this ${name} is ${currency}${invoice.total.value}.`);
  }
  return found;
}
