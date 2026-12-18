// Answers a narrow set of structured questions from the published facts, without a model call. It only proposes a
// selection; `validateAnswer` then applies exactly the checks a model's selection must pass. Anything less than one
// clear value for one named document or party is declined, and the model or the evidence-only answer takes over.
import type { Evidence } from "@/lib/retrieval/evidence";
import { normalizeQuestion, queryTerms, requestedParties, wantsIdentifiers } from "@/lib/retrieval/query";
import { totalKind } from "@/lib/extraction/vocabulary";
import { asksForParty, identifierSubject, sameParty } from "./compatibility";
import { quotableNote } from "./grounding";
import { allAbout, asksForTotal, requestedParts } from "./parts";

type Fact = NonNullable<Evidence["fact"]>;
type Selection = { selections: { kind: "fact" | "excerpt"; evidenceId: string; wording: string | null; roleEvidenceId: string | null }[] };
const select = (item: Evidence, related: Evidence | null = null): Selection =>
  ({ selections: [{ kind: "fact", evidenceId: item.id, wording: null, roleEvidenceId: related?.id ?? null }] });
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
  const document = namedDocument(question, evidence, scoped);
  const inDocument = (item: Evidence) => item.documentId === document;
  // One value answers one request. A question with several is answered here only when every clause asks for something
  // recognised, all about the one named document, and each has its own clear value. Otherwise it goes to the model.
  if (/\band\b|&/.test(text) || (text.match(/\b(?:what|who|whom|whose|which|when|where|how)\b/g) ?? []).length > 1) {
    const parts = requestedParts(question);
    const printed = new Set(facts.filter((item) => inDocument(item) && item.fact.kind === "reference").map(({ fact }) => fact.value.toLowerCase()));
    if (!document || !allAbout(question, printed)) return null;
    const found = parts.map((part) => part && deterministicSelection(part.clause, evidence, document));
    return found.every((item) => item !== null) ? { selections: found.flatMap((item) => item!.selections) } : null;
  }
  // "What does the handwritten note on invoice X say?": the document's one readable note, whole. It is always for review.
  if (requestedParts(question).some((part) => part?.kind === "note")) {
    const notes = evidence.filter((item) => inDocument(item) && item.kind === "annotation");
    const wording = notes.length === 1 ? quotableNote(notes[0]!) : null;
    return wording && wording.length >= 3 && wording.length <= 500
      ? { selections: [{ kind: "excerpt", evidenceId: notes[0]!.id, wording, roleEvidenceId: null }] } : null;
  }
  const { roles } = requestedParties(question);

  // "What is Pine Studio's GSTIN?" or "What is the seller's GSTIN on invoice X?"
  if (wantsIdentifiers(question)) {
    const subject = identifierSubject(question);
    const identifiers = facts.filter(({ fact }) => fact.kind === "identifier" && !!fact.name);
    if (subject) return single(identifiers.filter(({ fact }) => sameParty(subject, fact.name!)));
    if (roles.length !== 1 || !document) return null;
    const printed = identifiers.filter((item) => inDocument(item) && item.fact.role === roles[0]);
    if (printed.length || roles[0] !== "manufacturer") return single(printed);
    // The invoice names its manufacturer, and a separate registration of exactly that name gives the GSTIN.
    const makers = facts.filter((item) => inDocument(item) && item.fact.kind === "party" && item.fact.role === "manufacturer");
    if (!single(makers)) return null;
    const registered = identifiers.filter((item) => !inDocument(item) && item.fact.role === "registrant" && same(item.fact.name!, makers[0]!.fact.value));
    return single(registered) && select(registered[0]!, makers[0]!);
  }
  // "Who is the seller on invoice X?"
  if (asksForParty(question) && roles.length === 1 && document) {
    return single(facts.filter((item) => inDocument(item) && item.fact.kind === "party" && item.fact.role === roles[0]));
  }
  if (!document || roles.length) return null;
  // "What is the invoice total / amount payable / credit amount of X?": the printed total, never a recalculated one.
  if (asksForTotal(question)) {
    return single(facts.filter((item) => inDocument(item) && item.fact.kind === "amount" && totalKind(item.fact.role) === "total"));
  }
  // "Which invoice does credit note X correct?"
  if (/\b(?:original|correct(?:s|ed)?|against|refer(?:s|red)? to|relates? to)\b/.test(text) && /\b(?:invoice|bill)\b/.test(text)) {
    return single(facts.filter((item) => inDocument(item) && item.fact.kind === "reference" && same(item.fact.role, "original invoice number")));
  }
  return null;
}
