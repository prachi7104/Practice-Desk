// The three retrieval strategies over one corpus and one authorization path.
//  A. bm25:   the released public.chat_retrieve RPC, called exactly as src/lib/chat/mutations.ts calls it.
//  B. dense:  exact cosine search over the SAME retrieval units, fetched through the same scope check
//             (experiment.retrieval_units -> private.chat_scope). Vectors are looked up by unit id AFTER scoping,
//             so nothing outside the authorized, published, Ready corpus can ever be ranked.
//  C. hybrid: Reciprocal Rank Fusion of A's ranked (non-bridge) candidates and B's ranking; A's name-follow bridge
//             candidates are kept unchanged after the fused list.
// All three hand their candidates to the production assembleEvidence (8 items, 9,200 characters).
import { createHash } from "node:crypto";
import { candidateSchema, type Candidate, type Snapshot } from "@/lib/retrieval/evidence";
import { normalizeQuestion, queryTerms, requestedParties, wantsDeadline, wantsIdentifiers } from "@/lib/retrieval/query";
import { asService, type Db } from "./db";

export type Scope = { actor: string; workspaceId: string; documentId: string | null };
export type Unit = Candidate & { firmId: string; workspaceId: string; searchText: string };
export const CANDIDATE_LIMIT = 32; // chat_retrieve's ranked limit (plus up to 12 bridges)

const strip = (u: Record<string, unknown>): Candidate => candidateSchema.parse(Object.fromEntries(Object.entries(u).filter(([k]) =>
  ["id", "documentId", "filename", "generation", "page", "lineStart", "lineEnd", "box", "approx", "kind", "section", "text",
    "context", "contextSource", "fact", "score", "bridge"].includes(k))));

export async function snapshot(db: Db, scope: Scope, question: string): Promise<Snapshot> {
  const key = createHash("sha256").update(JSON.stringify([scope.workspaceId, scope.documentId, normalizeQuestion(question), "bm25-3"])).digest("hex");
  const row = await asService<{ snapshot: Snapshot }>(db, "select public.chat_read_cache($1,$2,$3,$4,$5)",
    [scope.actor, scope.workspaceId, scope.documentId, key, key]);
  return row.snapshot;
}

export async function bm25(db: Db, scope: Scope, question: string, snap: Snapshot): Promise<Candidate[]> {
  const { direct, expanded, exact } = queryTerms(question);
  const rows = await asService<unknown[] | null>(db, "select public.chat_retrieve($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [
    scope.actor, scope.workspaceId, scope.documentId, JSON.stringify(snap), direct, expanded, exact,
    requestedParties(question).roles, wantsDeadline(question), wantsIdentifiers(question)]);
  if (rows === null) throw new Error("snapshot changed during the benchmark");
  return candidateSchema.array().max(44).parse(rows);
}

/** Authorized retrieval units for a scope: Ready documents, published generation, optional document filter. */
export async function scopedUnits(db: Db, scope: Scope): Promise<Unit[]> {
  return await asService<Unit[]>(db, "select experiment.retrieval_units($1,$2,$3)", [scope.actor, scope.workspaceId, scope.documentId]);
}

export type VectorStore = { dim: number; index: Map<string, number>; data: Float32Array };

/** Exact cosine ranking (vectors are L2-normalised, so the dot product is the cosine). */
export function dense(units: Unit[], query: Float32Array, store: VectorStore, depth = CANDIDATE_LIMIT): Candidate[] {
  const scored: { unit: Unit; score: number }[] = [];
  for (const unit of units) {
    const row = store.index.get(unit.id);
    if (row === undefined) throw new Error(`missing vector for authorized unit ${unit.id}`);
    let dot = 0;
    const offset = row * store.dim;
    for (let i = 0; i < store.dim; i++) dot += store.data[offset + i]! * query[i]!;
    scored.push({ unit, score: dot });
  }
  scored.sort((a, b) => b.score - a.score || a.unit.id.localeCompare(b.unit.id));
  return scored.slice(0, depth).map(({ unit, score }) => strip({ ...unit, score, bridge: false }));
}

export type HybridConfig = { k: number; denseDepth: number; bm25Weight: number; denseWeight: number; identifierGuard: boolean };
export const DEFAULT_HYBRID: HybridConfig = { k: 60, denseDepth: CANDIDATE_LIMIT, bm25Weight: 1, denseWeight: 1, identifierGuard: false };

const exactKey = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}./_-]+/gu, " ")} `;

/** Weighted RRF: score(d) = sum_i w_i / (k + rank_i(d)). Raw BM25 and cosine scores are never mixed. */
export function hybrid(bm25Candidates: Candidate[], denseRanked: Candidate[], question: string, config: HybridConfig): Candidate[] {
  const lexical = bm25Candidates.filter((c) => !c.bridge);
  const bridges = bm25Candidates.filter((c) => c.bridge);
  const fused = new Map<string, { item: Candidate; score: number }>();
  const add = (list: Candidate[], weight: number) => list.forEach((item, i) => {
    const entry = fused.get(item.id) ?? { item, score: 0 };
    entry.score += weight / (config.k + i + 1);
    fused.set(item.id, entry);
  });
  add(lexical, config.bm25Weight);
  add(denseRanked.slice(0, config.denseDepth), config.denseWeight);
  let ranked = [...fused.values()].sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  if (config.identifierGuard) {
    // Optional, separately evaluated: units that literally contain a query identifier stay ahead of the rest.
    const exact = queryTerms(question).exact;
    const guarded = (c: Candidate) => exact.some((t) => exactKey(`${c.text} ${c.section ?? ""} ${c.fact?.value ?? ""}`).includes(` ${t} `));
    if (exact.length) ranked = [...ranked.filter((r) => guarded(r.item)), ...ranked.filter((r) => !guarded(r.item))];
  }
  const ids = new Set(ranked.slice(0, CANDIDATE_LIMIT).map((r) => r.item.id));
  return [
    ...ranked.slice(0, CANDIDATE_LIMIT).map(({ item, score }) => ({ ...item, score, bridge: false })),
    ...bridges.filter((b) => !ids.has(b.id)),
  ];
}
