// Relevance matching and per-question metrics. Judgments come from datasets/expected-evidence.json, which was
// authored from the original fixtures. Nothing here looks at which strategy produced a ranking.
import type { Candidate, Evidence } from "@/lib/retrieval/evidence";

export type Matcher = { file: string; page?: number | number[]; text?: string; section?: string; kind?: string;
  role?: string; value?: string; name?: string };
export type Group = { id: string; description: string; alternatives: Matcher[]; identifier: boolean; role: boolean; clause: string | null };
export type Probe = { group: string; type: "fact" | "excerpt"; role?: string | null; value?: string | null; pattern?: string; linkRole?: string | null };
export type Judgment = { expectedAnswer: string[]; groups: Group[]; distractors: Matcher[]; reason: string; multiSource: boolean;
  requiredDocuments: string[]; groundingProbes: Probe[]; unsupportedReason: string | null; answerable: boolean };
export type Question = { id: string; need: string; category: string; difficulty: string; workspace: string; document: string | null;
  question: string; split: string; known: boolean; answerable: boolean; tags: string[]; lexicalOverlap: string; bm25KnownNeed: boolean };

type Item = Pick<Candidate, "filename" | "page" | "kind" | "section" | "text" | "fact">;
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const same = (a: string | null | undefined, b: string) => (a ?? "").toLowerCase() === b.toLowerCase();

export function matches(item: Item, m: Matcher) {
  if (item.filename !== m.file) return false;
  if (m.page !== undefined && !(Array.isArray(m.page) ? m.page.includes(item.page) : item.page === m.page)) return false;
  if (m.kind && item.kind !== m.kind) return false;
  if (m.section && !(item.section ?? "").includes(m.section)) return false;
  if ((m.role || m.value || m.name) && !item.fact) return false;
  if (m.role && !same(item.fact!.role, m.role)) return false;
  if (m.value && !same(item.fact!.value, m.value)) return false;
  if (m.name && !same(item.fact!.name, m.name)) return false;
  if (m.text && !new RegExp(m.text, "i").test(flat(item.text))) return false;
  return true;
}

export const groupsCovered = (item: Item, groups: Group[]) => groups.filter((g) => g.alternatives.some((a) => matches(item, a))).map((g) => g.id);
const relevant = (item: Item, j: Judgment) => groupsCovered(item, j.groups).length > 0;
const clauseOf = (section: string | null) => section?.split(" › ").at(-1)?.match(/^(\d+(?:\.\d+)+)\s/)?.[1] ?? null;

/** Ranking metrics over an ordered list (raw candidates or final evidence). */
export function rankingMetrics(list: Item[], j: Judgment) {
  const required = j.groups.map((g) => g.id);
  const rel = list.map((item) => relevant(item, j));
  const firstRelevant = rel.indexOf(true);
  const coveredAt = (k: number) => new Set(list.slice(0, k).flatMap((item) => groupsCovered(item, j.groups)));
  const hit = (k: number) => coveredAt(k).size > 0 ? 1 : 0;
  const recall = (k: number) => required.length ? coveredAt(k).size / required.length : 0;
  const precision = (k: number) => rel.slice(0, k).filter(Boolean).length / k;
  // Coverage nDCG@8: a position gains 1 when it covers a required group not covered higher up. The ideal list covers
  // one new group per position, so a single-group question reduces to binary nDCG on the first relevant unit.
  let dcg = 0;
  const seen = new Set<string>();
  list.slice(0, 8).forEach((item, i) => {
    const fresh = groupsCovered(item, j.groups).filter((g) => !seen.has(g));
    fresh.forEach((g) => seen.add(g));
    if (fresh.length) dcg += 1 / Math.log2(i + 2);
  });
  let ideal = 0;
  for (let i = 0; i < Math.min(8, required.length); i++) ideal += 1 / Math.log2(i + 2);
  const distractorRank = list.findIndex((item) => !relevant(item, j) && j.distractors.some((d) => matches(item, d)));
  return {
    hit1: hit(1), hit3: hit(3), hit5: hit(5), hit8: hit(8), precision5: precision(5), recall5: recall(5), recall8: recall(8),
    mrr8: firstRelevant >= 0 && firstRelevant < 8 ? 1 / (firstRelevant + 1) : 0, ndcg8: ideal ? dcg / ideal : 0,
    complete8: required.length && coveredAt(8).size === required.length ? 1 : 0,
    firstRelevantRank: firstRelevant >= 0 ? firstRelevant + 1 : null,
    distractorAboveFirstRelevant: distractorRank >= 0 && (firstRelevant < 0 || distractorRank < firstRelevant) ? 1 : 0,
    groupRanks: Object.fromEntries(required.map((g) => [g, (() => {
      const i = list.findIndex((item) => groupsCovered(item, j.groups).includes(g));
      return i >= 0 ? i + 1 : null;
    })()])),
  };
}

/** Evidence-completeness measures on the final (assembled, at most 8) evidence. */
export function evidenceMetrics(evidence: Evidence[], j: Judgment) {
  const covered = new Set(evidence.flatMap((item) => groupsCovered(item, j.groups)));
  const all = (groups: Group[]) => groups.length ? (groups.every((g) => covered.has(g.id)) ? 1 : 0) : null;
  const docs = new Set(evidence.map((e) => e.filename));
  const pageOk = (g: Group) => evidence.some((e) => g.alternatives.some((a) => a.file === e.filename &&
    (a.page === undefined || (Array.isArray(a.page) ? a.page.includes(e.page) : a.page === e.page))));
  const clauseGroups = j.groups.filter((g) => g.clause);
  return {
    groupCoverage: j.groups.length ? covered.size / j.groups.length : null,
    complete: all(j.groups),
    correctDocument: j.requiredDocuments.length ? (j.requiredDocuments.every((d) => docs.has(d)) ? 1 : 0) : null,
    correctPage: j.groups.length ? (j.groups.every(pageOk) ? 1 : 0) : null,
    correctClause: clauseGroups.length ? (clauseGroups.every((g) => evidence.some((e) => clauseOf(e.section) === g.clause!.trim()
      && e.filename === g.alternatives[0]!.file)) ? 1 : 0) : null,
    identifierEvidence: all(j.groups.filter((g) => g.identifier)),
    roleEvidence: all(j.groups.filter((g) => g.role)),
    missingGroups: j.groups.filter((g) => !covered.has(g.id)).map((g) => g.id),
    evidenceCount: evidence.length,
  };
}
