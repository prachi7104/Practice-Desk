// Reads the synthetic unfamiliar documents with the production reader, extraction, checks, passages and facts, and
// scores them against expected.ts. No fixture pack and no network are needed: `npm run eval:unfamiliar`.
// The scan uses a model answer saved from one live call. To record it again (one Gemini call, needs GEMINI_API_KEY):
//   RECORD=1 npm run eval:unfamiliar
// To redraw the scan (its saved answer then no longer matches and must be recorded again): REGENERATE_SCAN=1.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { extract } from "@/lib/extraction/extract";
import { buildFacts } from "@/lib/extraction/facts";
import { extractionSchema, type Extraction } from "@/lib/extraction/schema";
import { pageContentSchema, ProcessingError, type StoredPage } from "@/lib/processing/contract";
import { createGemini } from "@/lib/processing/gemini";
import { buildPassages } from "@/lib/processing/passages";
import { reader } from "@/lib/processing/reader";
import { readAnswer } from "@/lib/processing/vision";
import { detectMediaType } from "@/lib/uploads/file-type";
import { report, score, type Score } from "../score";
import { digitalFixtures, SCAN, stationeryScan } from "./documents";
import { UNFAMILIAR } from "./expected";

const HERE = "evaluation/unfamiliar";
const FIXTURES = path.join(HERE, "fixtures"), ANSWERS = path.join(HERE, "answers"), RESULTS = path.join(HERE, "results");
const clean = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase().replace(/(\d),(?=\d{2,3}\b)/g, "$1");

/** A model for the reader: replays the saved answer for these exact bytes, or records one from a live call. */
function savedModel(name: string, bytes: Buffer, state: { calls: number; missing: boolean }) {
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const recording = process.env.RECORD === "1";
  const live = recording ? createGemini({ reserve: async () => ({ callId: "record", reason: null, waitSeconds: null, failures: 0 }), finish: async () => {} },
    async (url, init) => {
      const response = await fetch(url, init);
      if (!response.ok) console.warn(`model call returned ${response.status}: ${String((await response.clone().json().catch(() => ({})) as { error?: { message?: string } }).error?.message ?? "").slice(0, 160)}`);
      const body = await response.clone().json().catch(() => null) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
      const text = body?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
      if (text) writeFileSync(path.join(ANSWERS, `${name}-${digest}-${state.calls}.json`), JSON.stringify(JSON.parse(text), null, 1));
      return response;
    }) : null;
  return {
    name: recording ? "live" : "saved",
    async look(jpeg: Buffer, page: number, until: number) {
      state.calls += 1;
      if (live) return live.look(jpeg, page, until);
      const saved = path.join(ANSWERS, `${name}-${digest}-${state.calls}.json`);
      if (!existsSync(saved)) { state.missing = true; throw new Error(`no saved answer ${saved}`); }
      return readAnswer(JSON.parse(readFileSync(saved, "utf8")));
    },
  };
}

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

it("synthetic unfamiliar documents, through the production reading code", async () => {
  mkdirSync(FIXTURES, { recursive: true });
  mkdirSync(ANSWERS, { recursive: true });
  mkdirSync(RESULTS, { recursive: true });
  const files = digitalFixtures();
  for (const [name, bytes] of Object.entries(files)) writeFileSync(path.join(FIXTURES, name), bytes);
  const scanPath = path.join(FIXTURES, SCAN);
  if (process.env.REGENERATE_SCAN === "1" || !existsSync(scanPath)) writeFileSync(scanPath, await stationeryScan());
  files[SCAN] = readFileSync(scanPath);
  expect(Object.keys(files).sort()).toEqual(Object.keys(UNFAMILIAR).sort());

  const scores: Score[] = [];
  const checks: Record<string, Integrity & { pages: number; method: string }> = {};
  const notReplayed: string[] = [];
  for (const name of Object.keys(UNFAMILIAR).sort()) {
    const bytes = files[name]!;
    const state = { calls: 0, missing: false };
    const model = savedModel(name, bytes, state);
    const started = performance.now();
    let outcome = "ready", extraction: Extraction | null = null, pages: StoredPage[] = [];
    try {
      const document = await reader.open({ bytes, mediaType: detectMediaType(bytes)! }, { maxPages: 60, model: () => model });
      for (let page = 1; page <= document.pageCount; page += 1) {
        const read = await document.readPage(page, Date.now() + 100_000);
        pages.push({ page, ...read, content: pageContentSchema.parse(read.content) });
      }
      await document.close();
      extraction = extractionSchema.parse(extract(pages));
    } catch (error) {
      if (!state.missing && !(error instanceof ProcessingError)) throw error;
      outcome = error instanceof ProcessingError ? error.code : "not_replayed";
      pages = [];
    }
    if (state.missing) { notReplayed.push(name); continue; }
    const ms = performance.now() - started;
    scores.push(score(name, UNFAMILIAR[name]!, { outcome, extraction, pages, calls: state.calls, ms }));
    if (extraction) checks[name] = { ...integrity(pages, extraction), pages: pages.length, method: [...new Set(pages.map(({ method }) => method))].join("+") };
  }

  const rows = Object.entries(checks).map(([name, c]) => `| ${name} | ${c.pages} | ${c.method} | ${c.facts_on_page}/${c.facts} | ${c.passages_on_page}/${c.passages} |`);
  const what = Object.entries(UNFAMILIAR).map(([name, { what }]) => `| ${name} | ${what} |`);
  writeFileSync(path.join(RESULTS, "unfamiliar.md"), report("Unfamiliar synthetic documents", scores,
    "Original synthetic documents (see `evaluation/unfamiliar/README.md`) read by the production reader, extraction, checks, passages and facts, run locally. The scan uses one saved model answer recorded from a live call, so this run makes no calls. Results are recorded as they are: a miss is a finding, not a test failure."
    + (notReplayed.length ? `\n\nNot scored, because no saved model answer matches these bytes: ${notReplayed.join(", ")}.` : ""))
    + `\n\n## Documents\n\n| File | What it tests |\n|---|---|\n${what.join("\n")}\n\n## Citation integrity\n\nEach structured fact's value, and every word of each search passage, must be printed on the page it cites. Passages that restate a fact as a sentence are covered by the fact check.\n\n| File | Pages | Read as | Facts on their cited page | Passages on their cited page |\n|---|---|---|---|---|\n${rows.join("\n")}\n`
    + (Object.values(checks).some((c) => c.broken.length) ? `\n### Not found on the cited page\n\n${Object.entries(checks).flatMap(([name, c]) => c.broken.map((line) => `- ${name}: ${line}`)).join("\n")}\n` : ""));

  // Invariants that must hold whatever the reading quality: every document opens, and nothing is cited to a page it
  // is not printed on. Reading quality itself is reported above, not asserted.
  expect(scores.map((s) => [s.file, s.outcome])).toEqual(scores.map((s) => [s.file, true]));
  expect(Object.values(checks).flatMap((c) => c.broken)).toEqual([]);
  if (existsSync(path.join(ANSWERS, `${SCAN}-${createHash("sha256").update(files[SCAN]!).digest("hex").slice(0, 16)}-1.json`))) expect(notReplayed).toEqual([]);
}, 300_000);
