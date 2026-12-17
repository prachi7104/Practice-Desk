// The scorer itself, on made-up readings: extra rows, blank cells and pages must count.
import { expect, it } from "vitest";
import type { Expected } from "../../evaluation/expected";
import { score, type Read } from "../../evaluation/score";
import type { Extraction } from "@/lib/extraction/schema";

const source = (page: number) => ({ page, line: 1, box: null, text: "" });
const cell = (value: string | null) => value;
const item = (sku: string, amount: string, page = 1, unitPrice: string | null = null) => ({
  id: sku, source: source(page), sku: cell(sku), description: cell("Synthetic widget"), hsn: null, quantity: cell("1"), unit: null,
  unitPrice: cell(unitPrice), discount: null, taxRate: null, amount: cell(amount), calculatedAmount: null, review: false,
});
const line = (text: string) => ({ text, box: null });
function read(items: ReturnType<typeof item>[], pages: string[][], registerRows = 0): Read {
  const extraction = {
    type: "invoice", annotations: [], warnings: [], parties: [], registration: null,
    invoice: { items, totals: [] }, register: registerRows ? { rows: Array.from({ length: registerRows }, (_, at) => ({ id: String(at), source: source(1), cells: [String(at + 1)] })) } : null,
  } as unknown as Extraction;
  return { outcome: "ready", extraction, calls: 0, ms: 0,
    pages: pages.map((lines, at) => ({ page: at + 1, method: "text", content: { lines: lines.map(line), tables: [] } as never })) };
}
const base: Expected = { folder: "synthetic", outcome: "ready", type: "invoice" };

it("counts extra rows against the row measure", () => {
  const expected = { ...base, rows: { count: 1 } };
  expect(score("a", expected, read([item("W-1", "10.00"), item("W-2", "20.00")], [[]])).rows).toEqual([0, 1]);
  expect(score("a", expected, read([item("W-1", "10.00")], [[]])).rows).toEqual([1, 1]);
  expect(score("a", { ...base, rows: { count: 4 } }, read([item("W-1", "10.00"), item("W-2", "1.00"), item("W-3", "1.00")], [[]])).rows).toEqual([3, 4]);
});

it("counts every register row read beyond the printed ones", () => {
  const expected = { ...base, allRows: [[1, "1"]] as [number, ...string[]][] };
  expect(score("a", expected, read([], [[]], 1)).allRows).toEqual([1, 1]);
  expect(score("a", expected, read([], [[]], 3)).allRows).toEqual([1, 3]);
});

it("requires a blank printed cell to be read blank, and skips only cells marked not checked", () => {
  const expected = (unitPrice: string | null): Expected => ({ ...base, cells: { in: "items", columns: ["sku", "unitPrice", "amount"], rows: [["W-1", unitPrice, "10.00"]] } });
  expect(score("a", expected(""), read([item("W-1", "10.00", 1, "4.00")], [[]])).cells).toEqual([2, 3]);
  expect(score("a", expected(""), read([item("W-1", "10.00")], [[]])).cells).toEqual([3, 3]);
  expect(score("a", expected(null), read([item("W-1", "10.00", 1, "4.00")], [[]])).cells).toEqual([2, 2]);
});

it("fails every cell of a row that was not found, blank ones included", () => {
  const expected: Expected = { ...base, cells: { in: "items", columns: ["sku", "unitPrice"], rows: [["W-9", ""]] } };
  expect(score("a", expected, read([item("W-1", "10.00")], [[]])).cells).toEqual([0, 2]);
});

it("finds an item only on the page its row is printed on", () => {
  const expected: Expected = { ...base, cells: { in: "items", columns: ["sku", "amount"], rows: [["W-1", "10.00"]], pages: [2] } };
  expect(score("a", expected, read([item("W-1", "10.00", 1)], [[], []])).cells).toEqual([0, 2]);
  expect(score("a", expected, read([item("W-1", "10.00", 2)], [[], []])).cells).toEqual([2, 2]);
});

it("finds a snippet on its own page, and never across a page break", () => {
  const pages = [["Synthetic heading"], ["Second page", "closing words"]];
  expect(score("a", { ...base, text: [[2, "Synthetic heading"]] }, read([], pages)).text).toEqual([0, 1]);
  expect(score("a", { ...base, text: [[1, "Synthetic heading"]] }, read([], pages)).text).toEqual([1, 1]);
  expect(score("a", { ...base, text: ["heading Second"] }, read([], pages)).text).toEqual([0, 1]);
  expect(score("a", { ...base, text: ["page closing"] }, read([], pages)).text).toEqual([1, 1]);
});
