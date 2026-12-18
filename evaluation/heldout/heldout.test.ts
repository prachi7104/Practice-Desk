// Reads the held-out synthetic documents with the production reader, extraction, checks, passages and facts, and
// scores them against expected.ts with the shared scorer. Digital PDFs only: no model calls, no network.
//   npm run eval:heldout
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { extract } from "@/lib/extraction/extract";
import { buildFacts } from "@/lib/extraction/facts";
import { extractionSchema, type Extraction } from "@/lib/extraction/schema";
import { pageContentSchema, type StoredPage } from "@/lib/processing/contract";
import { buildPassages } from "@/lib/processing/passages";
import { reader } from "@/lib/processing/reader";
import { report, score, type Score } from "../score";
import { heldoutFixtures } from "./documents";
import { HELDOUT } from "./expected";

const HERE = "evaluation/heldout";
const clean = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase().replace(/(\d),(?=\d{2,3}\b)/g, "$1");

type Integrity = { facts: number; facts_on_page: number; passages: number; passages_on_page: number; broken: string[] };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A value is on a page when its text is, or for a date stored as ISO, when the page shows that day, month and year. */
function printedOn(page: string, value: string) {
  const date = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!date) return page.includes(clean(value));
  const [, year, month, day] = date as unknown as [string, string, string, string];
  const days = new Set([day, String(Number(day))]);
  return page.includes(year) && [...page.matchAll(/\d+/g)].some(([digits]) => days.has(digits))
    && (page.includes(MONTHS[Number(month) - 1]!) || new RegExp(`\\b0?${Number(month)}\\b`).test(page));
}

/** Every structured fact must be printed on the page it cites, and every passage's words must be on its page.
 * Passages that restate a fact as a sentence are covered by the fact check. */
function integrity(pages: StoredPage[], extraction: Extraction): Integrity {
  const text = new Map(pages.map(({ page, content }) => [page, clean(content.lines.map((line) => line.text.replaceAll("\t", " ")).join(" "))]));
  const facts = buildFacts(extraction), passages = buildPassages(pages, extraction).filter((passage) => passage.kind !== "fact");
  const broken: string[] = [];
  const factsOk = facts.filter((fact) => {
    const ok = printedOn(text.get(fact.page) ?? "", fact.value);
    if (!ok) broken.push(`fact ${fact.kind}/${fact.role} "${fact.value}" not on page ${fact.page}`);
    return ok;
  }).length;
  const passagesOk = passages.filter((passage) => {
    const page = text.get(passage.page) ?? "";
    const missing = (clean(passage.text).match(/[\p{L}\p{N}][\p{L}\p{N}.,/-]*/gu) ?? []).filter((word) => !page.includes(word.replace(/[.,]$/, "")));
    if (missing.length) broken.push(`passage ${passage.kind} on page ${passage.page}: ${missing.slice(0, 3).join(", ")} not on that page`);
    return !missing.length;
  }).length;
  return { facts: facts.length, facts_on_page: factsOk, passages: passages.length, passages_on_page: passagesOk, broken };
}

it("held-out synthetic documents, through the production reading code", async () => {
  mkdirSync(path.join(HERE, "fixtures"), { recursive: true });
  mkdirSync(path.join(HERE, "results"), { recursive: true });
  const files = heldoutFixtures();
  expect(Object.keys(files).sort()).toEqual(Object.keys(HELDOUT).sort());
  const scores: Score[] = [];
  const checks: Record<string, Integrity> = {};
  for (const name of Object.keys(HELDOUT).sort()) {
    const bytes = files[name]!;
    writeFileSync(path.join(HERE, "fixtures", name), bytes);
    const started = performance.now();
    const document = await reader.open({ bytes, mediaType: "application/pdf" }, { maxPages: 60, model: () => { throw new Error("no model in the held-out run"); } });
    const pages: StoredPage[] = [];
    for (let page = 1; page <= document.pageCount; page += 1) {
      const read = await document.readPage(page, Date.now() + 100_000);
      pages.push({ page, ...read, content: pageContentSchema.parse(read.content) });
    }
    await document.close();
    const extraction = extractionSchema.parse(extract(pages));
    scores.push(score(name, HELDOUT[name]!, { outcome: "ready", extraction, pages, calls: 0, ms: performance.now() - started }));
    checks[name] = integrity(pages, extraction);
  }
  const rows = Object.entries(checks).map(([name, c]) => `| ${name} | ${c.facts_on_page}/${c.facts} | ${c.passages_on_page}/${c.passages} |`);
  const what = Object.entries(HELDOUT).map(([name, { what }]) => `| ${name} | ${what} |`);
  writeFileSync(path.join(HERE, "results", process.env.HELDOUT_OUT ?? "heldout.md"), report("Held-out synthetic documents", scores,
    "Held-out documents (see `evaluation/heldout/README.md`), written before the spatial reading change and not used to tune it, read locally by the production code. No model calls.")
    + `\n\n## Documents\n\n| File | What it tests |\n|---|---|\n${what.join("\n")}\n\n## Citation integrity\n\n| File | Facts on their cited page | Passages on their cited page |\n|---|---|---|\n${rows.join("\n")}\n`
    + (Object.values(checks).some((c) => c.broken.length) ? `\n### Not found on the cited page\n\n${Object.entries(checks).flatMap(([name, c]) => c.broken.map((line) => `- ${name}: ${line}`)).join("\n")}\n` : ""));
  expect(Object.values(checks).flatMap((c) => c.broken)).toEqual([]);
}, 300_000);
