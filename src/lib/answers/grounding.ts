import { z } from "zod";
import type { Evidence } from "@/lib/retrieval/evidence";
import { queryTerms, requestedParties, wantsIdentifiers } from "@/lib/retrieval/query";
import { answersType, asksForParty, identifierSubject, overriddenFor, precedenceBetween, sameParty, sharesSubject } from "./compatibility";
import { canonicalWording, sourceSentences } from "./source-wording";

// 5: facts only from the document a question names, quotable numbered clauses, invoice issuers as sellers, answers
// from facts without a model. 4: question-to-evidence compatibility and explicit conflicts. A new version withholds
// older cached answers.
export const ANSWER_VERSION = "source-bound-7";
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
  status: z.enum(["answered", "partial", "conflict", "not_found"]),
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

// A handwritten note may be quoted only whole, only for a question about handwriting or notes, and always marks the
// answer for review: handwriting is read by a model and can be misread.
const asksAboutHandwriting = (question: string) => /handwrit|annotat|scribbl|\b(?:pen|hand|written) ?notes?\b|\bnotes? (?:written|in pen|by hand)\b|handwritten note/i.test(question);
export function quotableNote(item: Evidence) {
  const text = item.text.trim();
  return !item.fact && item.kind === "annotation" && text && !/\[illegible\]/i.test(text) && text.length <= 1100 ? text : null;
}
/** What the model may quote from an item: its eligible sentences, or a handwritten note whole. */
export function quotable(item: Evidence) {
  const note = quotableNote(item);
  return note ? [note] : eligibleExcerpts(item);
}

type Checked = { claim: Claim; topical: boolean };

/** The selected wording must be a whole eligible sentence of the item, and must not be a general rule that another
 * clause in the evidence explicitly overrides for what this question asks about. */
function excerpt(item: Evidence, selection: Selection, question: string, evidence: Map<string, Evidence>): Checked | null {
  if (!selection.wording || selection.roleEvidenceId) return null;
  const note = quotableNote(item);
  if (note) {
    if (!asksAboutHandwriting(question) || canonicalWording(note) !== canonicalWording(selection.wording)) return null;
    return { claim: { text: note, sources: [cite(item, note)] }, topical: true };
  }
  const quote = eligibleExcerpts(item).find((sentence) => canonicalWording(sentence) === canonicalWording(selection.wording!));
  if (!quote || overriddenFor(question, item, evidence.values())) return null;
  const terms = queryTerms(question);
  const sectionId = item.section?.split(" › ").at(-1)?.match(/^\d+(?:\.\d+)+/)?.[0];
  let topical = sharesSubject(question, quote, item.section);
  if (topical === null) {
    // The question names no subject (for example "What is the deadline?"), so fall back to shared wording.
    const words = new Set(canonicalWording(quote).match(/[\p{L}\p{N}]+/gu));
    topical = [...terms.direct, ...terms.expanded].some((term) => words.has(term));
  }
  return { claim: { text: quote, sources: [cite(item, quote)] }, topical: topical || !!(sectionId && terms.exact.includes(sectionId)) };
}

const valueToken = /\d+(?:[.,]\d+)*/g;
const signature = (sentence: string) => canonicalWording(sentence).replace(valueToken, "#");
const valuesOf = (sentence: string) => (canonicalWording(sentence).match(valueToken) ?? []).join(" ");
const heading = (item: Evidence) => canonicalWording((item.section ?? "").replace(/\d+(?:\.\d+)*\.?/g, " "));

/**
 * Two eligible sentences in different evidence items that are identical except for their values (so the same subject,
 * qualifiers, trigger, direction and unit), under the same heading, with no stated precedence or amendment between
 * them. Returns the competing sentence for a selected one, so both are shown and neither is presented as authoritative.
 */
function competing(item: Evidence, quote: string, evidence: Map<string, Evidence>) {
  const shape = signature(quote);
  if (!shape.includes("#")) return null;
  for (const other of evidence.values()) {
    if (other.id === item.id || heading(other) !== heading(item)) continue;
    const rival = eligibleExcerpts(other).find((sentence) => signature(sentence) === shape && valuesOf(sentence) !== valuesOf(quote));
    if (rival && !precedenceBetween(item, other, evidence.values())) return { item: other, quote: rival };
  }
  return null;
}

function factClaim(item: Evidence, selection: Selection, evidence: Map<string, Evidence>, question: string): Claim | null {
  const fact = item.fact;
  if (!fact || selection.wording !== null || !item.text.trim()) return null;
  const related = selection.roleEvidenceId ? evidence.get(selection.roleEvidenceId) : undefined;
  const role = related?.fact?.role ?? fact.role;
  const names = requestedParties(question).roles;
  if (names.length && (fact.kind === "party" || fact.kind === "identifier") && !names.includes(role)) return null;
  // A name answers "who", not "what is their bank account" or "what was their revenue".
  if (fact.kind === "party" && !asksForParty(question)) return null;
  if (selection.roleEvidenceId && (!related?.text.trim() || related.fact?.kind !== "party" ||
    related.fact.role !== "manufacturer" || fact.kind !== "identifier" || fact.role !== "registrant" ||
    !fact.name || normalized(related.fact.value) !== normalized(fact.name) || related.documentId === item.documentId)) return null;
  // A question about "invoice NST-441" is answered only from the document that prints NST-441 (or, for a related
  // registration, from the document that links to it). A fact from another invoice is not about the one asked for.
  const exact = queryTerms(question).exact;
  const prints = (documentId: string, term: string) => [...evidence.values()].some((other) => other.documentId === documentId
    && normalized([other.text, other.fact?.value ?? "", other.context ?? ""].join(" ")).includes(term));
  if (exact.length && !exact.some((term) => prints(item.documentId, term) || (related && prints(related.documentId, term)))) return null;
  // A document number the question already states is its subject, not its answer ("Why was invoice X cancelled?" →
  // "invoice number · X"). Names and GSTINs may still be confirmed ("Is 27… the GSTIN of …?").
  if (fact.kind === "reference" && normalized(question).includes(normalized(fact.value))) return null;
  if (fact.kind === "identifier") {
    if (!fact.name || !gstin.test(fact.value) || !wantsIdentifiers(question)) return null;
    // "Pine Studio's GSTIN" must be Pine Studio's, not another party's identifier that happens to be in the evidence.
    const subject = identifierSubject(question);
    if (subject && !sameParty(subject, fact.name) && !(related?.fact && sameParty(subject, related.fact.value))) return null;
    const name = normalized(fact.name);
    const alternatives = new Set([...evidence.values()].flatMap(({ fact: other }) =>
      other?.kind === "identifier" && other.name && normalized(other.name) === name && gstin.test(other.value)
        ? [normalized(other.value)] : []));
    if (alternatives.size > 1 && !queryTerms(question).exact.includes(normalized(fact.value))) return null;
    return { text: fact.name + " (" + role + ") · GSTIN " + fact.value,
      sources: related ? [cite(related), cite(item)] : [cite(item)] };
  }
  const terms = queryTerms(question);
  // The fact's label must be what was asked: a word of the question, or a phrase of its vocabulary ("invoice total"
  // brings "amount payable").
  const label = normalized(fact.role);
  if (fact.kind !== "party" && ![...terms.direct, ...terms.expanded].some((term) => label.split(/\W+/).includes(term)
    || (term.includes(" ") && ` ${label} `.includes(` ${term} `)))) return null;
  if (fact.kind === "party" && !names.length && !normalized(question).includes(normalized(fact.value))) return null;
  return { text: fact.role + " · " + fact.value, sources: [cite(item)] };
}

/** The model only selects facts or full source wording. Every displayed character is supplied by the server. */
export function validateAnswer(value: unknown, evidence: Evidence[], question: string): { answer: GroundedAnswer; cacheable: boolean } | null {
  const parsed = generatedSchema.safeParse(value);
  if (!parsed.success || !parsed.data.selections.length) return null;
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const claims: Claim[] = [];
  const kinds: (string | undefined)[] = [];
  const offTopic: string[] = [];
  const onTopic = new Set<string>();
  let review = false;
  for (const selection of parsed.data.selections) {
    const item = byId.get(selection.evidenceId);
    if (!item) return null;
    let claim: Claim | null;
    if (selection.kind === "excerpt") {
      const checked = excerpt(item, selection, question, byId);
      if (!checked) return null;
      if (checked.topical) onTopic.add(item.id);
      else offTopic.push(item.id);
      claim = checked.claim;
    } else claim = factClaim(item, selection, byId, question);
    if (!claim) return null;
    if (!claims.some((prior) => prior.text === claim.text && prior.sources.at(-1)?.evidenceId === item.id)) {
      claims.push(claim);
      kinds.push(item.fact?.kind);
    }
    review ||= !!item.fact?.review || !!byId.get(selection.roleEvidenceId ?? "")?.fact?.review || item.kind === "annotation";
  }
  // A sentence that is not itself about the question may only accompany an on-topic sentence of the same clause,
  // such as "This specific rule overrides the standard deadline." after the rule it qualifies.
  if (offTopic.some((id) => !onTopic.has(id))) return null;
  if (!answersType(question, claims.map(({ text }, index) => ({ text, kind: kinds[index] })))) return null;
  let conflict = false;
  for (const claim of [...claims]) {
    const item = byId.get(claim.sources[0]!.evidenceId);
    if (!item || item.fact || claim.sources.length !== 1) continue;
    const rival = competing(item, claim.text, byId);
    if (!rival) continue;
    conflict = true;
    if (!claims.some((prior) => prior.text === rival.quote && prior.sources[0]?.evidenceId === rival.item.id)) {
      claims.push({ text: rival.quote, sources: [cite(rival.item, rival.quote)] });
    }
  }
  const selectsParty = parsed.data.selections.some(({ evidenceId: id }) => ["party", "identifier"].includes(byId.get(id)?.fact?.kind ?? ""));
  const unavailableRole = selectsParty && requestedParties(question).roles.some((role) => !parsed.data.selections.some((selection) =>
    byId.get(selection.roleEvidenceId ?? selection.evidenceId)?.fact?.role === role));
  const uncertainty = review ? "review_required" : unavailableRole ? "missing_evidence" : null;
  const answer: GroundedAnswer = { status: conflict ? "conflict" : uncertainty ? "partial" : "answered", claims: claims.slice(0, 8), uncertainty };
  return { answer, cacheable: uncertainty === null && new TextEncoder().encode(JSON.stringify(answer)).length <= 8_000 };
}
