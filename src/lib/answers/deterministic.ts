// Answers a narrow set of structured questions from the published facts, without a model call. It only proposes a
// selection; `validateAnswer` then applies exactly the checks a model's selection must pass. Anything less than one
// clear value for one named document or party is declined, and the model or the evidence-only answer takes over.
import type { Evidence } from "@/lib/retrieval/evidence";
import { normalizeQuestion, queryTerms, requestedParties, wantsIdentifiers } from "@/lib/retrieval/query";
import { totalKind } from "@/lib/extraction/vocabulary";
import { asksForParty, identifierSubject, sameParty } from "./compatibility";

type Fact = NonNullable<Evidence["fact"]>;
type Selection = { selections: { kind: "fact"; evidenceId: string; wording: null; roleEvidenceId: string | null }[] };
const select = (item: Evidence): Selection => ({ selections: [{ kind: "fact", evidenceId: item.id, wording: null, roleEvidenceId: null }] });
const same = (a: string, b: string) => a.normalize("NFKC").trim().toLowerCase() === b.normalize("NFKC").trim().toLowerCase();

/** The one document the question names by its printed invoice or credit note number, or the one it is limited to. */
function namedDocument(question: string, evidence: Evidence[], scoped: string | null) {
  if (scoped) return scoped;
  const exact = queryTerms(question).exact;
  const documents = new Set(evidence.filter(({ fact }) => fact?.kind === "reference" && /\b(?:invoice|credit note|bill) number\b/.test(fact.role)
    && !/\boriginal\b/.test(fact.role) && exact.includes(fact.value.toLowerCase())).map(({ documentId }) => documentId));
  return documents.size === 1 ? [...documents][0]! : null;
}

/** Exactly one value among the facts, none of them marked for review; otherwise nothing. */
function single(items: Evidence[]): Selection | null {
  if (!items.length || items.some(({ fact }) => fact!.review)) return null;
  return new Set(items.map(({ fact }) => fact!.value.trim().toLowerCase())).size === 1 ? select(items[0]!) : null;
}

export function deterministicSelection(question: string, evidence: Evidence[], scoped: string | null = null): Selection | null {
  const facts = evidence.filter((item): item is Evidence & { fact: Fact } => !!item.fact && !!item.text.trim());
  const text = normalizeQuestion(question);
  // One value answers one request. "What does the note say, and what is its total?" asks two things, and the total
  // alone would be shown as a complete answer, so a question with "and" or a second question word goes to the model.
  if (/\band\b|&/.test(text) || (text.match(/\b(?:what|who|whom|whose|which|when|where|how)\b/g) ?? []).length > 1) return null;
  const document = namedDocument(question, evidence, scoped);
  const inDocument = (item: Evidence) => item.documentId === document;
  const { roles } = requestedParties(question);

  // "What is Pine Studio's GSTIN?" or "What is the seller's GSTIN on invoice X?"
  if (wantsIdentifiers(question)) {
    const subject = identifierSubject(question);
    const identifiers = facts.filter(({ fact }) => fact.kind === "identifier" && !!fact.name);
    if (subject) return single(identifiers.filter(({ fact }) => sameParty(subject, fact.name!)));
    if (roles.length === 1 && document) return single(identifiers.filter((item) => inDocument(item) && item.fact.role === roles[0]));
    return null;
  }
  // "Who is the seller on invoice X?"
  if (asksForParty(question) && roles.length === 1 && document) {
    return single(facts.filter((item) => inDocument(item) && item.fact.kind === "party" && item.fact.role === roles[0]));
  }
  if (!document || roles.length) return null;
  // "What is the invoice total / amount payable / credit amount of X?": the printed total, never a recalculated one.
  if (/\b(?:total|amount (?:payable|due)|credit amount|balance due)\b/.test(text) && !/\b(?:sub ?total|net|taxable|before tax|tax amount)\b/.test(text)) {
    return single(facts.filter((item) => inDocument(item) && item.fact.kind === "amount" && totalKind(item.fact.role) === "total"));
  }
  // "Which invoice does credit note X correct?"
  if (/\b(?:original|correct(?:s|ed)?|against|refer(?:s|red)? to|relates? to)\b/.test(text) && /\b(?:invoice|bill)\b/.test(text)) {
    return single(facts.filter((item) => inDocument(item) && item.fact.kind === "reference" && same(item.fact.role, "original invoice number")));
  }
  return null;
}
