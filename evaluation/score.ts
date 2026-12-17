// Compares what Practice Desk read from a fixture with what a person reads in it. Each measure keeps its
// own count, so a perfect table cannot hide a missing note, and the other way round. Extra rows count against
// the row measures, a cell expected to be blank must be blank, and page-tagged cells and snippets must be on that page.
import type { Extraction } from "@/lib/extraction/schema";
import type { PageContent } from "@/lib/processing/contract";
import type { Expected } from "./expected";

export type Read = { outcome: string; extraction: Extraction | null; pages: { page: number; method: string; rotation?: number; content: PageContent }[]; calls: number; ms: number };
type Count = [right: number, of: number];
export type Score = {
  file: string; outcome: boolean; type: boolean | null;
  fields: Count; rows: Count; sum: boolean | null; cells: Count; allRows: Count; text: Count; hand: Count;
  warnings: Count; falseAlarms: string[]; vision: boolean | null; rotation: boolean | null;
  calls: number; ms: number; misses: string[];
};

const clean = (value: string | null | undefined) => {
  const text = (value ?? "").replace(/\s+/g, " ").trim().replace(/(\d),(?=\d{2,3}\b)/g, "$1");
  return /^[-(₹$€£\d,.\s%)]+$/.test(text) ? text.replaceAll(",", "").replace(/\s/g, "") : text;
};

/** The value at a path such as "invoice.number", "seller.gstin" or "total.tax". */
export function pick(extraction: Extraction, path: string): string | null {
  const [head, tail] = path.split(".") as [string, string];
  const { invoice, registration, parties } = extraction;
  if (head === "invoice") return invoice ? (invoice[tail as "number"]?.value ?? null) : null;
  if (head === "registration") return registration ? (registration[tail as "gstin"]?.value ?? null) : null;
  if (head === "total") return invoice?.totals.find((total) => total.kind === tail)?.value ?? null;
  const party = parties.find(({ role }) => role === head);
  return party ? party[tail as "name" | "gstin"].value : null;
}

export function score(file: string, expected: Expected, read: Read): Score {
  const misses: string[] = [];
  const count = (checks: [boolean, string][]): Count => {
    for (const [ok, what] of checks) if (!ok) misses.push(what);
    return [checks.filter(([ok]) => ok).length, checks.length];
  };
  const result: Score = {
    file, outcome: read.outcome === expected.outcome, type: null, fields: [0, 0], rows: [0, 0], sum: null, cells: [0, 0], allRows: [0, 0], text: [0, 0], hand: [0, 0],
    warnings: [0, 0], falseAlarms: [], vision: null, rotation: null, calls: read.calls, ms: read.ms, misses,
  };
  if (!result.outcome) misses.push(`outcome ${read.outcome}`);
  const x = read.extraction;
  if (expected.outcome !== "ready" || !x) return result;

  result.type = x.type === expected.type;
  if (!result.type) misses.push(`type ${x.type}`);
  result.fields = count(Object.entries(expected.fields ?? {}).map(([path, value]) => {
    const found = pick(x, path);
    return [clean(found) === clean(value), `${path}: ${JSON.stringify(found)}`];
  }));

  const list = x.register?.rows.map(({ cells }) => cells) ?? x.invoice?.items ?? [];
  if (expected.rows) {
    // Missing and extra rows both count against it: 2 rows read where 1 is printed scores 0 of 1.
    const { count: printed } = expected.rows;
    result.rows = [Math.max(0, printed - Math.abs(list.length - printed)), printed];
    if (list.length !== printed) misses.push(`${list.length} rows where ${printed} are printed`);
    if (expected.rows.sum && x.invoice) {
      const total = x.invoice.items.reduce((sum, item) => sum + Math.round(Number(item.amount ?? NaN) * 100), 0) / 100;
      result.sum = total.toFixed(2) === expected.rows.sum;
      if (!result.sum) misses.push(`rows add up to ${total.toFixed(2)}`);
    }
  }

  if (expected.cells) {
    const { columns, rows } = expected.cells;
    const where = expected.cells.in;
    const checks: [boolean, string][] = [];
    rows.forEach((truth, index) => {
      const key = clean(truth.find((cell) => cell));
      // null: not checked. "": printed blank, so the extraction must be blank too. A row that is not found fails every cell.
      if (where === "items") {
        const page = expected.cells!.pages?.[index];
        const item = x.invoice?.items.find((entry) => [entry.sku, entry.description].some((value) => clean(value) === key)
          && (page === undefined || entry.source.page === page));
        columns.forEach((column, at) => {
          if (truth[at] === null || truth[at] === undefined) return;
          const found = !item ? null : column === "quantity unit" ? `${item.quantity ?? ""} ${item.unit ?? ""}` : (item[column as "sku"] ?? null);
          checks.push([!!item && clean(found) === clean(truth[at]), `${key}${page ? ` (page ${page})` : ""} ${column}: ${item ? JSON.stringify(found) : "row not found"}`]);
        });
      } else {
        // Each value must sit under its own column heading, not merely somewhere in the row.
        const tables = read.pages.find(({ page }) => page === where.page)?.content.tables ?? [];
        const found = tables.flatMap((table) => table.rows.map((row) => ({ row, columns: table.columns.map(clean) })))
          .find(({ row }) => row.cells.some((cell) => clean(cell) === key));
        truth.forEach((cell, at) => {
          if (cell === null || cell === undefined) return;
          const column = found?.columns.indexOf(clean(columns[at])) ?? -1;
          const value = column < 0 ? null : found!.row.cells[column] ?? null;
          checks.push([column >= 0 && clean(value) === clean(cell), `${key} ${columns[at]}: ${found ? JSON.stringify(value) : "row not found"}`]);
        });
      }
    });
    result.cells = count(checks);
  }

  if (expected.allRows) {
    const rows = x.register?.rows ?? [];
    const checks: [boolean, string][] = expected.allRows.map(([page, ...cells], at) => {
      const row = rows[at];
      const same = row?.source.page === page && row.cells.length === cells.length && row.cells.every((cell, index) => clean(cell) === clean(cells[index]));
      return [same, `register row ${at + 1}: ${JSON.stringify(row?.cells ?? null)}`];
    });
    // Each register row read beyond the printed ones is one more row that does not match.
    for (const extra of rows.slice(expected.allRows.length)) checks.push([false, `extra register row: ${JSON.stringify(extra.cells)}`]);
    result.allRows = count(checks);
  }

  // A snippet must be within one page: on its tagged page, or on any single page when untagged.
  const pageText = new Map(read.pages.map(({ page, content }) => [page, clean(content.lines.map((line) => line.text.replaceAll("\t", " ")).join(" "))]));
  result.text = count((expected.text ?? []).map((entry) => {
    const [page, snippet] = typeof entry === "string" ? [null, entry] : entry;
    const found = page === null ? [...pageText.values()].some((text) => text.includes(clean(snippet))) : !!pageText.get(page)?.includes(clean(snippet));
    return [found, `text "${snippet}"${page === null ? "" : ` on page ${page}`}`];
  }));
  const notes = x.annotations.map(({ text }) => (text === null ? null : clean(text)));
  result.hand = count((expected.hand ?? []).map((note) => [notes.includes(note === null ? null : clean(note)), `note ${JSON.stringify(note)} (read ${JSON.stringify(notes)})`]));

  const shown = x.warnings.filter(({ severity }) => severity === "review");
  result.warnings = count((expected.warnings ?? []).map(({ code, difference }) => [shown.some((warning) => warning.code === code && (!difference || warning.difference === difference)), `warning ${code} ${difference ?? ""}`]));
  const named = new Set((expected.warnings ?? []).map(({ code }) => code));
  result.falseAlarms = shown.filter(({ code }) => !named.has(code)).map(({ code, message }) => `${code}: ${message}`);
  if (expected.visionPages !== undefined) {
    const vision = read.pages.filter(({ method }) => method !== "text").length;
    result.vision = vision === expected.visionPages;
    if (!result.vision) misses.push(`${vision} pages read from pictures`);
  }
  if (expected.rotation !== undefined) {
    result.rotation = read.pages[0]?.rotation === expected.rotation;
    if (!result.rotation) misses.push(`rotation ${read.pages[0]?.rotation}`);
  }
  return result;
}

const sum = (scores: Score[], key: "fields" | "rows" | "cells" | "allRows" | "text" | "hand" | "warnings"): Count => scores.reduce<Count>(([a, b], score) => [a + score[key][0], b + score[key][1]], [0, 0]);
const share = ([right, of]: Count) => (of === 0 ? "–" : `${right}/${of} (${((right / of) * 100).toFixed(1)}%)`);
const yes = (value: boolean | null) => (value === null ? "–" : value ? "yes" : "**no**");

/** A Markdown report with every denominator shown. */
export function report(title: string, scores: Score[], note: string) {
  const lines = [`# ${title}`, "", note, "", "| File | Outcome | Type | Fields | Rows | Rows add up | Cells | Text | Handwriting | Warnings | False alarms | Pictures | Turn | Calls | Seconds |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const s of scores) {
    lines.push(`| ${s.file} | ${yes(s.outcome)} | ${yes(s.type)} | ${share(s.fields)} | ${share(s.rows)} | ${yes(s.sum)} | ${share(s.cells)} | ${share(s.text)} | ${share(s.hand)} | ${share(s.warnings)} | ${s.falseAlarms.length} | ${yes(s.vision)} | ${yes(s.rotation)} | ${s.calls} | ${(s.ms / 1000).toFixed(1)} |`);
  }
  lines.push("", "## Totals", "",
    `* Correct outcome (processed, or correctly refused): ${scores.filter((s) => s.outcome).length}/${scores.length}`,
    `* Document type: ${scores.filter((s) => s.type).length}/${scores.filter((s) => s.type !== null).length}`,
    `* Fields: ${share(sum(scores, "fields"))}`, `* Rows found: ${share(sum(scores, "rows"))}`,
    `* Row amounts add up to the printed net: ${scores.filter((s) => s.sum).length}/${scores.filter((s) => s.sum !== null).length}`,
    `* Table cells checked: ${share(sum(scores, "cells"))}`, `* Register rows matching the printed register in every cell: ${share(sum(scores, "allRows"))}`, `* Transcription snippets present: ${share(sum(scores, "text"))}`,
    `* Handwritten notes read as written (an unreadable mark counts when reported as unreadable): ${share(sum(scores, "hand"))}`,
    `* Expected warnings shown: ${share(sum(scores, "warnings"))}`, `* Review warnings with a code not expected for that file (possible false alarms): ${scores.reduce((n, s) => n + s.falseAlarms.length, 0)}`,
    `* Model calls: ${scores.reduce((n, s) => n + s.calls, 0)}`, `* Total processing time: ${(scores.reduce((n, s) => n + s.ms, 0) / 1000).toFixed(1)} s`,
    "", "## Differences", "");
  for (const s of scores) for (const what of [...s.misses, ...s.falseAlarms.map((alarm) => `extra warning ${alarm}`)]) lines.push(`* ${s.file}: ${what}`);
  if (scores.every((s) => s.misses.length === 0 && s.falseAlarms.length === 0)) lines.push("None.");
  return `${lines.join("\n")}\n`;
}
