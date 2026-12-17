// The inspector keeps its state in the address: which page is shown, what is highlighted on it, and which part
// of a long table is open. Links are then ordinary links, Back works, and nothing is left over between clients.
import type { Box } from "@/lib/processing/contract";
import type { Source } from "@/lib/extraction/schema";

export const ROWS_PER_PAGE = 50;
export type View = { page: number; at: Box | null; approx: boolean; line: number | null; rows: number };
type Query = Record<string, string | string[] | undefined>;

const whole = (value: Query[string], most: number) => {
  const number = typeof value === "string" && /^\d{1,6}$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(number, 1), Math.max(most, 1));
};

/** Anything unusable in the address falls back to the first page with nothing highlighted. */
export function readView(query: Query, pageCount: number, rowCount: number): View {
  const parts = typeof query.at === "string" ? query.at.split(",").map((part) => (/^[01](\.\d{1,6})?$/.test(part) ? Number(part) : NaN)) : [];
  const at = parts.length === 4 && parts.every((part) => part >= 0 && part <= 1) ? (parts as Box) : null;
  return {
    page: whole(query.page, pageCount), at, approx: query.approx === "1",
    line: typeof query.line === "string" && /^[1-9]\d{0,4}$/.test(query.line) ? Number(query.line) : null,
    rows: whole(query.rows, Math.ceil(rowCount / ROWS_PER_PAGE)),
  };
}

/** The address that shows one place. `rows` is kept, so checking a row does not close the part of the table it is in. */
export function hrefTo(source: Pick<Source, "page" | "line" | "box" | "approx">, rows: number) {
  const query = new URLSearchParams({ page: String(source.page) });
  if (source.line) query.set("line", String(source.line));
  if (source.box) query.set("at", source.box.map((part) => Number(part.toFixed(4))).join(","));
  if (source.box && source.approx) query.set("approx", "1");
  if (rows > 1) query.set("rows", String(rows));
  return `?${query}`;
}
