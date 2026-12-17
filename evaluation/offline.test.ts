// Reads every fixture with the real reader, extraction and checks, using saved model answers instead of live
// calls. Deterministic and free: `npm run eval`. Needs the fixtures, which are not in the repository:
// set FIXTURES_DIR to the unpacked folder.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { extract } from "@/lib/extraction/extract";
import { buildFacts } from "@/lib/extraction/facts";
import { extractionSchema } from "@/lib/extraction/schema";
import { pageContentSchema, ProcessingError, type StoredPage } from "@/lib/processing/contract";
import { buildPassages } from "@/lib/processing/passages";
import { reader } from "@/lib/processing/reader";
import { readAnswer } from "@/lib/processing/vision";
import { detectMediaType } from "@/lib/uploads/file-type";
import { EXPECTED } from "./expected";
import { report, score, type Score } from "./score";

const DIR = process.env.FIXTURES_DIR ?? "";

it.runIf(existsSync(DIR))("every fixture, from saved answers", async () => {
  const files = (readdirSync(DIR, { recursive: true }) as string[]).filter((file) => path.basename(file) in EXPECTED);
  expect(files.map((file) => path.basename(file)).sort()).toEqual(Object.keys(EXPECTED).sort());
  const scores: Score[] = [];
  for (const file of files) {
    const name = path.basename(file);
    const bytes = readFileSync(path.join(DIR, file));
    let calls = 0;
    const look = async (_jpeg: Buffer, page: number) => {
      const saved = path.join("evaluation/answers", `${name}-${page}-${++calls}.json`);
      if (!existsSync(saved)) throw new Error(`no saved answer ${saved}`);
      return readAnswer(JSON.parse(readFileSync(saved, "utf8"))); // checked exactly as a live answer is
    };
    const started = performance.now();
    let outcome = "ready", extraction = null, pages: StoredPage[] = [];
    try {
      const document = await reader.open({ bytes, mediaType: detectMediaType(bytes)! }, { maxPages: 60, model: () => ({ name: "saved", look }) });
      for (let page = 1; page <= document.pageCount; page += 1) {
        const read = await document.readPage(page, Date.now() + 100_000);
        pages.push({ page, ...read, content: pageContentSchema.parse(read.content) });
      }
      await document.close();
      extraction = extractionSchema.parse(extract(pages));
      buildPassages(pages, extraction);
      buildFacts(extraction);
    } catch (error) {
      if (!(error instanceof ProcessingError)) throw error;
      outcome = error.code;
      pages = [];
    }
    scores.push(score(name, EXPECTED[name]!, { outcome, extraction, pages, calls, ms: performance.now() - started }));
  }
  mkdirSync("evaluation/results", { recursive: true });
  writeFileSync("evaluation/results/offline.md", report("Fixture evaluation: saved model answers", scores,
    "The same code as production, run locally. Scans and photos use model answers saved from earlier live calls (`evaluation/answers`), so this run makes no calls and gives the same result every time. It does not show how a fresh live call would read the same picture."));
  expect(scores.filter((s) => s.outcome).length).toBe(files.length);
}, 300_000);
