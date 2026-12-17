// Development-set tuning. Reads ONLY datasets/development.json (new questions; known BM25 questions excluded) and
// applies the pre-registered criteria in datasets/decision-criteria.md. Writes results/tuning.json.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { connect } from "./db";
import { RESULTS } from "./paths";
import { inputsFor, judgments, loadQueries, loadStore, mean, questions, runStrategies, type Row, type StrategySpec } from "./runner";
import type { HybridConfig, VectorStore } from "./strategies";

it("tunes dense and hybrid on the development set only", async () => {
  const dev = questions("development.json").filter((q) => !q.known && q.split === "development");
  expect(dev.length).toBe(19);
  const J = judgments();
  const storeKeys = ["bge-small.mirror", "e5-small.mirror", "bge-base.mirror", "bge-small.section", "e5-small.section"];
  const stores = new Map<string, VectorStore>(storeKeys.map((k) => [k, loadStore(k)]));
  const queryVectors = new Map(["bge-small", "e5-small", "bge-base"].map((m) => [m, loadQueries(m)]));
  const db = await connect();
  const inputs = new Map<string, Awaited<ReturnType<typeof inputsFor>>>();
  try {
    for (const q of dev) inputs.set(q.id, await inputsFor(db, q));
  } finally {
    await db.end();
  }
  const evaluate = (specs: StrategySpec[]) => dev.flatMap((q) => runStrategies(q, J[q.id]!, inputs.get(q.id)!, specs, stores, queryVectors));
  const summarize = (rows: Row[], name: string) => {
    const mine = rows.filter((r) => r.strategy === name && r.raw);
    return { strategy: name, n: mine.length, rawRecall8: mean(mine.map((r) => r.raw!.recall8)), rawMrr8: mean(mine.map((r) => r.raw!.mrr8)),
      finalCoverage: mean(mine.map((r) => r.evidenceMetrics.groupCoverage)), finalComplete: mean(mine.map((r) => r.evidenceMetrics.complete)) };
  };

  // Stage 1: dense model and input format.
  const denseSpecs: StrategySpec[] = storeKeys.map((store) => ({ name: `dense:${store}`, kind: "dense", store, model: store.split(".")[0]! }));
  const stage1Rows = evaluate([{ name: "bm25", kind: "bm25" }, ...denseSpecs]);
  const stage1 = ["bm25", ...denseSpecs.map((s) => s.name)].map((n) => summarize(stage1Rows, n));
  const size: Record<string, number> = { "bge-small": 1, "e5-small": 1, "bge-base": 2 };
  const ranked = stage1.filter((s) => s.strategy !== "bm25").sort((a, b) => {
    if (Math.abs(a.rawRecall8! - b.rawRecall8!) > 0.01) return b.rawRecall8! - a.rawRecall8!;
    if (Math.abs(a.rawMrr8! - b.rawMrr8!) > 1e-9) return b.rawMrr8! - a.rawMrr8!;
    return size[a.strategy.split(":")[1]!.split(".")[0]!]! - size[b.strategy.split(":")[1]!.split(".")[0]!]!;
  });
  const chosenStore = ranked[0]!.strategy.replace("dense:", "");
  const chosenModel = chosenStore.split(".")[0]!;

  // Stage 2: hybrid grid on the chosen dense store.
  const grid: HybridConfig[] = [];
  for (const k of [10, 30, 60]) for (const denseDepth of [16, 32, 64]) for (const [bm25Weight, denseWeight] of [[1, 1], [1.5, 1], [1, 1.5]])
    for (const identifierGuard of [false, true]) grid.push({ k, denseDepth, bm25Weight: bm25Weight!, denseWeight: denseWeight!, identifierGuard });
  const name = (c: HybridConfig) => `hybrid:${chosenStore}:k${c.k}:d${c.denseDepth}:w${c.bm25Weight}-${c.denseWeight}:${c.identifierGuard ? "guard" : "noguard"}`;
  const hybridSpecs: StrategySpec[] = grid.map((config) => ({ name: name(config), kind: "hybrid", store: chosenStore, model: chosenModel, config }));
  const stage2Rows = evaluate(hybridSpecs);
  const stage2 = grid.map((c) => ({ config: c, ...summarize(stage2Rows, name(c)) }));
  const simplicity = (c: HybridConfig) => (c.k === 60 ? 0 : 1) + (c.denseDepth === 32 ? 0 : 1) + (c.bm25Weight === c.denseWeight ? 0 : 1) + (c.identifierGuard ? 1 : 0);
  const best = [...stage2].sort((a, b) => {
    if (Math.abs(a.finalCoverage! - b.finalCoverage!) > 1e-9) return b.finalCoverage! - a.finalCoverage!;
    if (Math.abs(a.rawRecall8! - b.rawRecall8!) > 1e-9) return b.rawRecall8! - a.rawRecall8!;
    if (Math.abs(a.rawMrr8! - b.rawMrr8!) > 1e-9) return b.rawMrr8! - a.rawMrr8!;
    return simplicity(a.config) - simplicity(b.config);
  })[0]!;
  // The guard is evaluated as a separate, documented enhancement: report the best configuration without it too.
  const bestNoGuard = stage2.filter((s) => !s.config.identifierGuard).sort((a, b) =>
    (b.finalCoverage! - a.finalCoverage!) || (b.rawRecall8! - a.rawRecall8!) || (b.rawMrr8! - a.rawMrr8!) || simplicity(a.config) - simplicity(b.config))[0]!;

  const perQuestion = dev.map((q) => ({ id: q.id, category: q.category,
    ...Object.fromEntries([...stage1Rows, ...stage2Rows.filter((r) => r.strategy === best.strategy)].filter((r) => r.questionId === q.id)
      .map((r) => [r.strategy, r.raw ? { recall8: r.raw.recall8, mrr8: r.raw.mrr8, coverage: r.evidenceMetrics.groupCoverage } : { returned: r.candidates.length }])) }));
  const result = {
    note: "Development set only (19 new questions, 17 answerable). Known BM25 questions and the held-out set were not used.",
    criteria: "datasets/decision-criteria.md", stage1, chosenDense: { store: chosenStore, model: chosenModel },
    stage2: stage2.map(({ config, strategy, ...m }) => ({ config, ...m })), chosenHybrid: best.config, chosenHybridMetrics: best,
    bestWithoutGuard: bestNoGuard.config, bestWithoutGuardMetrics: bestNoGuard, perQuestion,
  };
  writeFileSync(path.join(RESULTS, "tuning.json"), JSON.stringify(result, null, 1));
  console.info(JSON.stringify({ stage1, chosenStore, best: best.config, bestMetrics: best, bestNoGuard: bestNoGuard.config }, null, 1));
});
