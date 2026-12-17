// Shared evaluation loop: one corpus snapshot, one authorization path, the same questions and judgments, the same
// production evidence assembly (assembleEvidence: at most 8 items / 9,200 characters) for every strategy.
import { readFileSync } from "node:fs";
import path from "node:path";
import { assembleEvidence } from "@/lib/retrieval/assemble";
import type { Candidate, Evidence } from "@/lib/retrieval/evidence";
import type { Db } from "./db";
import { documentId, USERS, WORKSPACES, type WorkspaceKey } from "./layout";
import { evidenceMetrics, rankingMetrics, type Judgment, type Question } from "./metrics";
import { DATASETS, WORK } from "./paths";
import { bm25, dense, hybrid, scopedUnits, snapshot, type HybridConfig, type Scope, type Unit, type VectorStore } from "./strategies";

export const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
export const questions = (file: "development.json" | "held-out.json") => readJson<{ questions: Question[] }>(path.join(DATASETS, file)).questions;
export const judgments = () => readJson<{ judgments: Record<string, Judgment> }>(path.join(DATASETS, "expected-evidence.json")).judgments;

export function loadStore(key: string): VectorStore & { meta: Record<string, unknown> } {
  const ids = readJson<string[]>(path.join(WORK, "vectors", `${key}.ids.json`));
  const meta = readJson<Record<string, unknown>>(path.join(WORK, "vectors", `${key}.meta.json`));
  const buffer = readFileSync(path.join(WORK, "vectors", `${key}.f32`));
  const data = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
  const dim = meta.dimensions as number;
  if (data.length !== ids.length * dim) throw new Error(`vector file size mismatch for ${key}`);
  return { dim, data, index: new Map(ids.map((id, i) => [id, i])), meta };
}
export function loadQueries(model: string) {
  const raw = readJson<Record<string, number[]>>(path.join(WORK, "vectors", `${model}.queries.json`));
  return (q: string) => {
    const v = raw[q];
    if (!v) throw new Error(`no query vector for: ${q}`);
    return Float32Array.from(v);
  };
}

export const scopeOf = (q: Question): Scope => ({
  actor: USERS.owner, workspaceId: WORKSPACES[q.workspace as WorkspaceKey].id,
  documentId: q.document ? documentId(q.workspace as WorkspaceKey, q.document) : null,
});

export type StrategySpec =
  | { name: string; kind: "bm25" }
  | { name: string; kind: "dense"; store: string; model: string }
  | { name: string; kind: "hybrid"; store: string; model: string; config: HybridConfig };

export type Row = {
  questionId: string; strategy: string; candidates: Candidate[]; evidence: Evidence[];
  raw: ReturnType<typeof rankingMetrics> | null; final: ReturnType<typeof rankingMetrics> | null;
  evidenceMetrics: ReturnType<typeof evidenceMetrics>;
};

type Inputs = { bm25: Candidate[]; units: Unit[] };
export async function inputsFor(db: Db, q: Question): Promise<Inputs> {
  const scope = scopeOf(q);
  const snap = await snapshot(db, scope, q.question);
  return { bm25: await bm25(db, scope, q.question, snap), units: await scopedUnits(db, scope) };
}

export function runStrategies(q: Question, j: Judgment, inputs: Inputs, specs: StrategySpec[],
  stores: Map<string, VectorStore>, queryVectors: Map<string, (q: string) => Float32Array>): Row[] {
  const denseCache = new Map<string, Candidate[]>();
  const denseFor = (store: string, model: string) => {
    if (!denseCache.has(store)) denseCache.set(store, dense(inputs.units, queryVectors.get(model)!(q.question), stores.get(store)!, 64));
    return denseCache.get(store)!;
  };
  return specs.map((spec) => {
    const candidates = spec.kind === "bm25" ? inputs.bm25
      : spec.kind === "dense" ? denseFor(spec.store, spec.model).slice(0, 32)
        : hybrid(inputs.bm25, denseFor(spec.store, spec.model), q.question, spec.config);
    const evidence = assembleEvidence(candidates, q.question);
    return {
      questionId: q.id, strategy: spec.name, candidates, evidence,
      raw: j.answerable ? rankingMetrics(candidates, j) : null,
      final: j.answerable ? rankingMetrics(evidence, j) : null,
      evidenceMetrics: evidenceMetrics(evidence, j),
    };
  });
}

export const mean = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
