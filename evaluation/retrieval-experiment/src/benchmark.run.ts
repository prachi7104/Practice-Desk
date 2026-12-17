// Full benchmark with the configuration frozen in results/tuning.json: every question (development, known,
// held-out) through every strategy, then the deterministic grounding checks on each strategy's final evidence.
// Writes results/raw-results.json and results/per-query-results.csv. Aggregation, bootstrap and charts: python/analyze.py.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { eligibleExcerpts, validateAnswer } from "@/lib/answers/grounding";
import type { Evidence } from "@/lib/retrieval/evidence";
import { connect } from "./db";
import { groupsCovered, matches, type Judgment, type Probe, type Question } from "./metrics";
import { DATASETS, RESULTS } from "./paths";
import { inputsFor, judgments, loadQueries, loadStore, questions, readJson, runStrategies, type Row, type StrategySpec } from "./runner";
import type { HybridConfig, VectorStore } from "./strategies";

type Tuning = { chosenDense: { store: string; model: string }; chosenHybrid: HybridConfig };

function groundProbes(q: Question, j: Judgment, evidence: Evidence[]) {
  if (!j.groundingProbes.length) return null;
  const selections: { kind: "fact" | "excerpt"; evidenceId: string; wording: string | null; roleEvidenceId: string | null }[] = [];
  const missing: string[] = [];
  for (const p of j.groundingProbes as Probe[]) {
    const group = j.groups.find((g) => g.id === p.group)!;
    if (p.type === "fact") {
      const item = evidence.find((e) => e.fact && group.alternatives.some((a) => matches(e, a))
        && (!p.role || e.fact.role === p.role) && (!p.value || e.fact.value === p.value));
      if (!item) { missing.push(p.group); continue; }
      let link: Evidence | undefined;
      if (p.linkRole) link = evidence.find((e) => e.fact?.kind === "party" && e.fact.role === p.linkRole && e.fact.value === item.fact!.name);
      if (p.linkRole && !link) { missing.push(`${p.group}:link`); continue; }
      selections.push({ kind: "fact", evidenceId: item.id, wording: null, roleEvidenceId: link?.id ?? null });
    } else {
      let found = false;
      for (const item of evidence.filter((e) => group.alternatives.some((a) => matches(e, a)))) {
        const sentence = eligibleExcerpts(item).find((s) => new RegExp(p.pattern!, "i").test(s));
        if (sentence) { selections.push({ kind: "excerpt", evidenceId: item.id, wording: sentence, roleEvidenceId: null }); found = true; break; }
      }
      if (!found) missing.push(p.group);
    }
  }
  const checked = missing.length ? null : validateAnswer({ selections }, evidence, q.question);
  return { probes: j.groundingProbes.length, missing, available: !missing.length, status: checked?.answer.status ?? (missing.length ? "evidence_missing" : "rejected"),
    uncertainty: checked?.answer.uncertainty ?? null };
}

/** Worst case for an unsupported question: does ANY single selection from the evidence pass the server's checks? */
function worstCase(q: Question, evidence: Evidence[]) {
  let tried = 0, accepted = 0;
  const examples: string[] = [];
  for (const item of evidence) {
    const options = item.fact ? [{ kind: "fact", evidenceId: item.id, wording: null, roleEvidenceId: null }]
      : eligibleExcerpts(item).map((wording) => ({ kind: "excerpt", evidenceId: item.id, wording, roleEvidenceId: null }));
    for (const selection of options) {
      tried++;
      const checked = validateAnswer({ selections: [selection] }, evidence, q.question);
      if (checked && checked.answer.status !== "not_found") {
        accepted++;
        if (examples.length < 3) examples.push(`${item.filename} p${item.page}: ${checked.answer.claims[0]?.text.slice(0, 140)}`);
      }
    }
  }
  return { selectionsTried: tried, selectionsAccepted: accepted, examples };
}

it("runs the benchmark on every question with the frozen configuration", async () => {
  const tuning = readJson<Tuning>(path.join(RESULTS, "tuning.json"));
  const freeze = readJson<{ heldOutSha256: string }>(path.join(DATASETS, "freeze.json"));
  // The held-out hash is re-verified by python/verify.py with the same canonical form that froze it.
  const { store, model } = tuning.chosenDense;
  const hc = tuning.chosenHybrid;
  const specs: StrategySpec[] = [
    { name: "bm25", kind: "bm25" },
    { name: "dense", kind: "dense", store, model },
    { name: "hybrid", kind: "hybrid", store, model, config: hc },
    // Ablations (reported separately; not used for the decision).
    { name: "dense:bge-small", kind: "dense", store: "bge-small.mirror", model: "bge-small" },
    { name: "dense:e5-small", kind: "dense", store: "e5-small.mirror", model: "e5-small" },
    { name: "dense:bge-small+section", kind: "dense", store: "bge-small.section", model: "bge-small" },
    { name: "hybrid:bge-small", kind: "hybrid", store: "bge-small.mirror", model: "bge-small", config: hc },
    { name: "hybrid:k60-d32", kind: "hybrid", store, model, config: { ...hc, k: 60, denseDepth: 32 } },
    { name: "hybrid:+guard", kind: "hybrid", store, model, config: { ...hc, identifierGuard: true } },
  ];
  const stores = new Map<string, VectorStore>([...new Set(specs.flatMap((s) => "store" in s ? [s.store] : []))].map((k) => [k, loadStore(k)]));
  const queryVectors = new Map([...new Set(specs.flatMap((s) => "model" in s ? [s.model] : []))].map((m) => [m, loadQueries(m)]));
  const all = [...questions("development.json"), ...questions("held-out.json")];
  const J = judgments();
  const db = await connect();
  const rows: (Row & { grounding: ReturnType<typeof groundProbes>; worst: ReturnType<typeof worstCase> | null })[] = [];
  try {
    for (const q of all) {
      const inputs = await inputsFor(db, q);
      for (const row of runStrategies(q, J[q.id]!, inputs, specs, stores, queryVectors)) {
        rows.push({ ...row, grounding: J[q.id]!.answerable ? groundProbes(q, J[q.id]!, row.evidence) : null,
          worst: J[q.id]!.answerable ? null : worstCase(q, row.evidence) });
      }
    }
  } finally {
    await db.end();
  }
  const lite = (c: { id: string; filename: string; page: number; kind: string; section: string | null; fact: Evidence["fact"]; text: string }, j: Judgment) =>
    ({ id: c.id, file: c.filename, page: c.page, kind: c.kind, section: c.section, fact: c.fact ? `${c.fact.role}: ${c.fact.value}` : null,
      text: c.text.replace(/\s+/g, " ").slice(0, 140), groups: groupsCovered(c, j.groups),
      distractor: !groupsCovered(c, j.groups).length && j.distractors.some((d) => matches(c, d)) });
  const raw = rows.map((r) => {
    const q = all.find((x) => x.id === r.questionId)!;
    const j = J[r.questionId]!;
    return { questionId: r.questionId, split: q.split, category: q.category, need: q.need, workspace: q.workspace, strategy: r.strategy,
      candidates: r.candidates.map((c) => ({ ...lite(c, j), score: Math.round(c.score * 1e4) / 1e4, bridge: c.bridge })),
      evidence: r.evidence.map((e) => lite(e, j)), raw: r.raw, final: r.final, evidenceMetrics: r.evidenceMetrics, grounding: r.grounding, worst: r.worst };
  });
  writeFileSync(path.join(RESULTS, "raw-results.json"), JSON.stringify({ frozenHeldOutHash: freeze.heldOutSha256,
    tuning: { dense: tuning.chosenDense, hybrid: hc }, strategies: specs.map((s) => s.name), rows: raw }, null, 1));

  const cols = ["questionId", "split", "category", "need", "workspace", "strategy", "candidates", "evidenceCount",
    "hit1", "hit3", "hit5", "hit8", "precision5", "recall5", "recall8", "mrr8", "ndcg8", "firstRelevantRank", "distractorAboveFirstRelevant",
    "final_recall8", "final_mrr8", "groupCoverage", "complete", "correctDocument", "correctPage", "correctClause", "identifierEvidence",
    "roleEvidence", "missingGroups", "groundingStatus", "unsupportedAccepted"];
  const cell = (v: unknown) => v === null || v === undefined ? "" : typeof v === "string" && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v);
  const lines = [cols.join(",")].concat(raw.map((r) => [r.questionId, r.split, r.category, r.need, r.workspace, r.strategy, r.candidates.length,
    r.evidenceMetrics.evidenceCount, r.raw?.hit1, r.raw?.hit3, r.raw?.hit5, r.raw?.hit8, r.raw?.precision5, r.raw?.recall5, r.raw?.recall8,
    r.raw?.mrr8, r.raw?.ndcg8, r.raw?.firstRelevantRank, r.raw?.distractorAboveFirstRelevant, r.final?.recall8, r.final?.mrr8,
    r.evidenceMetrics.groupCoverage, r.evidenceMetrics.complete, r.evidenceMetrics.correctDocument, r.evidenceMetrics.correctPage,
    r.evidenceMetrics.correctClause, r.evidenceMetrics.identifierEvidence, r.evidenceMetrics.roleEvidence, r.evidenceMetrics.missingGroups.join("|"),
    r.grounding?.status, r.worst?.selectionsAccepted].map(cell).join(",")));
  writeFileSync(path.join(RESULTS, "per-query-results.csv"), lines.join("\n") + "\n");
  expect(raw.length).toBe(all.length * specs.length);
  expect(new Set(raw.map((r) => `${r.questionId}|${r.strategy}`)).size).toBe(raw.length);
});
