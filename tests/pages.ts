// Short ways to write page content in tests.
import type { Box, ExtractedPage, PageContent, StoredPage } from "@/lib/processing/contract";

const place = (at: number): Box => [0.1, 0.05 + at * 0.02, 0.5, 0.015];

/** One page holding one block of text. */
export const pageOf = (...lines: string[]): ExtractedPage => ({
  method: "text", extractor: "test/1", width: 600, height: 800, rotation: 0, warnings: [],
  content: { version: 2, lines: lines.map((text, at) => ({ text, box: place(at) })), tables: [], blocks: lines.length ? [{ id: "b1", kind: "text", from: 1, to: lines.length }] : [] },
});

type Part = string[] | { heading: string } | { note: string | null } | { columns: string[] | null; rows: (string | null)[][]; hand?: boolean };
/** A page from its parts: text, headings, notes added by hand and tables. `columns: null` is a table without headings. */
export function storedPage(page: number, ...parts: Part[]): StoredPage {
  const content: PageContent = { version: 2, lines: [], blocks: [], tables: [] };
  const push = (text: string, extra: object = {}) => { content.lines.push({ text, box: place(content.lines.length), ...extra }); return content.lines.length; };
  const block = (kind: PageContent["blocks"][number]["kind"], from: number) => void content.blocks.push({ id: `b${content.blocks.length + 1}`, kind, from, to: content.lines.length });
  for (const part of parts) {
    const from = content.lines.length + 1;
    if (Array.isArray(part)) { part.forEach((line) => push(line)); block("text", from); }
    else if ("heading" in part) { push(part.heading); block("heading", from); }
    else if ("note" in part) { push(part.note ?? "[illegible]", { hand: true, ...(part.note === null && { illegible: true }) }); block("note", from); }
    else {
      if (part.columns) push(part.columns.join("\t"));
      const rows = part.rows.map((cells) => { const line = push(cells.map((cell) => cell ?? "").join("\t")); return { line, box: place(line - 1), cells }; });
      content.tables.push({ id: `t${content.tables.length + 1}`, box: place(from), header: part.columns ? from : null, columns: part.columns ?? part.rows[0]!.map(() => ""), rows, ...(part.hand && { hand: true as const }) });
      block("table", from);
    }
  }
  return { page, method: "text", extractor: "test/1", width: 600, height: 800, rotation: 0, content, warnings: [] };
}
