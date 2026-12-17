import { z } from "zod";
import type { Evidence } from "@/lib/retrieval/evidence";
import { queryTerms, requestedParties, wantsIdentifiers } from "@/lib/retrieval/query";
import { canonicalWording, sourceSentences } from "./source-wording";

export const ANSWER_VERSION = "source-bound-3";
const evidenceId = z.string().min(1).max(100);
const selectionSchema = z.strictObject({
  kind: z.enum(["excerpt", "fact"]),
  evidenceId,
  wording: z.string().trim().min(3).max(500).nullable(),
  roleEvidenceId: evidenceId.nullable(),
});
export const generatedSchema = z.strictObject({ selections: z.array(selectionSchema).max(8) });
export const answerJsonSchema = z.toJSONSchema(generatedSchema, { target: "draft-7", unrepresentable: "any" });
export const renderedAnswerSchema = z.strictObject({
  status: z.enum(["answered", "partial", "not_found"]),
  claims: z.array(z.strictObject({
    text: z.string().min(1).max(1100),
    sources: z.array(z.strictObject({ evidenceId, quote: z.string().min(1).max(1100) })).min(1).max(2),
  })).max(8),
  uncertainty: z.enum(["missing_evidence", "review_required"]).nullable(),
});
export type GroundedAnswer = z.infer<typeof renderedAnswerSchema>;
type Claim = GroundedAnswer["claims"][number];
type Selection = z.infer<typeof selectionSchema>;
export const noAnswer: GroundedAnswer = { status: "not_found", claims: [], uncertainty: null };

const normalized = (text: string) => text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const gstin = /^\d{2}[A-Z0-9]{13}$/i;
function cite(item: Evidence, quote = item.text.trim()) {
  return { evidenceId: item.id, quote };
}

export function eligibleExcerpts(item: Evidence) {
  return !item.fact && item.kind !== "annotation" ? sourceSentences(item.text) : [];
}

function excerpt(item: Evidence, selection: Selection, question: string): Claim | null {
  if (!selection.wording || selection.roleEvidenceId) return null;
  const quote = eligibleExcerpts(item).find((sentence) => canonicalWording(sentence) === canonicalWording(selection.wording!));
  if (!quote) return null;
  const terms = queryTerms(question);
  const words = new Set(canonicalWording(quote).match(/[\p{L}\p{N}]+/gu));
  const topical = [...terms.direct, ...terms.expanded].some((term) => words.has(term));
  const sectionId = item.section?.split(" › ").at(-1)?.match(/^\d+(?:\.\d+)+/)?.[0];
  if (!topical && !(sectionId && terms.exact.includes(sectionId))) return null;
  return { text: quote, sources: [cite(item, quote)] };
}

function factClaim(item: Evidence, selection: Selection, evidence: Map<string, Evidence>, question: string): Claim | null {
  const fact = item.fact;
  if (!fact || selection.wording !== null || !item.text.trim()) return null;
  const related = selection.roleEvidenceId ? evidence.get(selection.roleEvidenceId) : undefined;
  const role = related?.fact?.role ?? fact.role;
  const names = requestedParties(question).roles;
  if (names.length && (fact.kind === "party" || fact.kind === "identifier") && !names.includes(role)) return null;
  if (selection.roleEvidenceId && (!related?.text.trim() || related.fact?.kind !== "party" ||
    related.fact.role !== "manufacturer" || fact.kind !== "identifier" || fact.role !== "registrant" ||
    !fact.name || normalized(related.fact.value) !== normalized(fact.name) || related.documentId === item.documentId)) return null;
  if (fact.kind === "identifier") {
    if (!fact.name || !gstin.test(fact.value) || !wantsIdentifiers(question)) return null;
    const name = normalized(fact.name);
    const alternatives = new Set([...evidence.values()].flatMap(({ fact: other }) =>
      other?.kind === "identifier" && other.name && normalized(other.name) === name && gstin.test(other.value)
        ? [normalized(other.value)] : []));
    if (alternatives.size > 1 && !queryTerms(question).exact.includes(normalized(fact.value))) return null;
    return { text: fact.name + " (" + role + ") · GSTIN " + fact.value,
      sources: related ? [cite(related), cite(item)] : [cite(item)] };
  }
  const terms = queryTerms(question);
  if (fact.kind !== "party" && ![...terms.direct, ...terms.expanded].some((term) => normalized(fact.role).split(/\W+/).includes(term))) return null;
  if (fact.kind === "party" && !names.length && !normalized(question).includes(normalized(fact.value))) return null;
  return { text: fact.role + " · " + fact.value, sources: [cite(item)] };
}

/** The model only selects facts or full source wording. Every displayed character is supplied by the server. */
export function validateAnswer(value: unknown, evidence: Evidence[], question: string): { answer: GroundedAnswer; cacheable: boolean } | null {
  const parsed = generatedSchema.safeParse(value);
  if (!parsed.success || !parsed.data.selections.length) return null;
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const claims: Claim[] = [];
  let review = false;
  for (const selection of parsed.data.selections) {
    const item = byId.get(selection.evidenceId);
    if (!item) return null;
    const claim = selection.kind === "excerpt" ? excerpt(item, selection, question) : factClaim(item, selection, byId, question);
    if (!claim) return null;
    if (!claims.some((prior) => prior.text === claim.text && prior.sources.at(-1)?.evidenceId === item.id)) claims.push(claim);
    review ||= !!item.fact?.review || !!byId.get(selection.roleEvidenceId ?? "")?.fact?.review;
  }
  const selectsParty = parsed.data.selections.some(({ evidenceId: id }) => ["party", "identifier"].includes(byId.get(id)?.fact?.kind ?? ""));
  const unavailableRole = selectsParty && requestedParties(question).roles.some((role) => !parsed.data.selections.some((selection) =>
    byId.get(selection.roleEvidenceId ?? selection.evidenceId)?.fact?.role === role));
  const uncertainty = review ? "review_required" : unavailableRole ? "missing_evidence" : null;
  const answer: GroundedAnswer = { status: uncertainty ? "partial" : "answered", claims, uncertainty };
  return { answer, cacheable: uncertainty === null && new TextEncoder().encode(JSON.stringify(answer)).length <= 8_000 };
}
