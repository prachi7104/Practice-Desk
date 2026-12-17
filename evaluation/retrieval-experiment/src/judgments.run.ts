// Sanity check of the ground truth against the corpus (not against any retrieval output): every required evidence
// group of every answerable question must be satisfiable by at least one authorized unit in its workspace. A group
// that matches nothing is either an authoring error or an extraction limitation, and is reported as such.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { WORKSPACES } from "./layout";
import { groupsCovered, matches, type Judgment, type Question } from "./metrics";
import { DATASETS, WORK } from "./paths";
import type { Unit } from "./strategies";

it("every evidence group exists in the corpus", () => {
  const corpus = JSON.parse(readFileSync(path.join(WORK, "corpus.json"), "utf8")) as { units: (Unit & { workspaceKey: string })[] };
  const judgments = JSON.parse(readFileSync(path.join(DATASETS, "expected-evidence.json"), "utf8")).judgments as Record<string, Judgment>;
  const questions = ["development.json", "held-out.json"].flatMap((f) =>
    JSON.parse(readFileSync(path.join(DATASETS, f), "utf8")).questions as Question[]);
  const report: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const q of questions) {
    const j = judgments[q.id]!;
    const units = corpus.units.filter((u) => u.workspaceId === WORKSPACES[q.workspace as keyof typeof WORKSPACES].id);
    const perGroup = Object.fromEntries(j.groups.map((g) => [g.id, units.filter((u) => groupsCovered(u, [g]).length).length]));
    const distractors = units.filter((u) => j.distractors.some((d) => matches(u, d))).length;
    for (const [g, n] of Object.entries(perGroup)) if (!n) problems.push(`${q.id}/${g}`);
    for (const f of j.requiredDocuments) if (!units.some((u) => u.filename === f)) problems.push(`${q.id}: document ${f} not in workspace`);
    report[q.id] = { workspace: q.workspace, relevantUnitsPerGroup: perGroup, distractorUnits: distractors };
  }
  writeFileSync(path.join(DATASETS, "judgment-check.json"), JSON.stringify({ problems, report }, null, 1));
  console.info(problems.length ? `PROBLEMS: ${problems.join(", ")}` : `all ${questions.length} questions' groups are satisfiable`);
  expect(problems).toEqual([]);
});
