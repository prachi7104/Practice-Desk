// The separate things a question asks for, such as a seller, a manufacturer and that manufacturer's GSTIN. Each part
// is recognised by general wording only. They let an answer say which part it could not verify, and let facts answer
// a question with several parts only when every part is understood.
import { normalizeQuestion, queryTerms, requestedParties, wantsIdentifiers } from "@/lib/retrieval/query";
import { asksAboutHandwriting, asksForParty, identifierSubject, sameParty } from "./compatibility";

export type Part =
  | { kind: "note" | "total"; clause: string; label: string }
  | { kind: "party"; clause: string; label: string; role: string }
  | { kind: "identifier"; clause: string; label: string; role: string | null; subject: string | null };
/** What a checked claim states: its fact's kind, role and name, or that it is a whole handwritten note. */
export type Stated = { text: string; kind?: string; role?: string; name?: string | null; note?: boolean };

/** A question for a printed total, not for a subtotal, a tax, or a total of something other than money. */
export function asksForTotal(question: string) {
  const text = normalizeQuestion(question);
  return /\b(?:total|amount (?:payable|due)|credit amount|balance due)\b/.test(text)
    && !/\b(?:sub ?total|net|taxable|before tax|tax|gst|discounts?|quantit(?:y|ies)|weight|units?|items?|number of)\b/.test(text);
}

function part(clause: string): Part | null {
  const { roles } = requestedParties(clause);
  const role = roles.length === 1 ? roles[0]! : null;
  if (asksAboutHandwriting(clause)) return { kind: "note", clause, label: "handwritten note" };
  if (wantsIdentifiers(clause)) {
    const subject = identifierSubject(clause);
    if (!subject && !role) return null;
    return { kind: "identifier", clause, label: subject ? `GSTIN of ${subject}`.slice(0, 80) : `GSTIN of the ${role}`, role, subject };
  }
  if (role && asksForParty(clause)) return { kind: "party", clause, label: role, role };
  if (!roles.length && asksForTotal(clause)) return { kind: "total", clause, label: "total" };
  return null;
}

/** The question's clauses, each with the part it asks for, or null for a clause this does not recognise. */
export function requestedParts(question: string): (Part | null)[] {
  return question.split(/[,;?]|\band\b|&/i).map((clause) => clause.trim()).filter((clause) => /[\p{L}\p{N}]/u.test(clause)).map(part);
}

function covers(part: Part, claim: Stated) {
  if (part.kind === "note") return !!claim.note;
  if (claim.note) return false;
  if (part.kind === "total") return claim.kind === "amount" || (!claim.kind && /\d[\d,]*\.\d{2}\b/.test(claim.text));
  if (part.kind === "party") {
    if (!claim.kind) return requestedParties(claim.text).roles.includes(part.role);
    return (claim.kind === "party" || claim.kind === "identifier") && claim.role === part.role;
  }
  if (part.kind === "identifier") {
    if (!claim.kind) return /\b\d{2}[A-Z0-9]{13}\b/i.test(claim.text);
    return claim.kind === "identifier" && (part.subject ? !!claim.name && sameParty(part.subject, claim.name) : claim.role === part.role);
  }
  return false;
}

/**
 * True when every clause asks for a different recognised thing about the one document whose printed numbers are given.
 * A clause that names another number, party or document ("and the total on the Rowan credit note") is not about it.
 */
export function allAbout(question: string, printed: Set<string>) {
  const parts = requestedParts(question);
  const numbers = (text: string) => queryTerms(text).direct.filter((word) => /\d/.test(word));
  return parts.length > 1 && new Set(parts.map((item) => item?.label)).size === parts.length
    && numbers(question).every((word) => printed.has(word))
    && parts.every((item) => {
      if (!item) return false;
      if (numbers(item.clause).length) return true;
      const named = item.kind !== "identifier" || !item.subject ? item.clause.replace(/^\p{L}+/u, "").replace(/\b(?:GSTINs?|GST|ID|INR)\b/g, "") : "";
      return !/\p{Lu}/u.test(named)
        && !/(?<!\bthis )\b(?:invoices?(?! (?:total|amount|number))|bills?|notes?(?! say)|credit|debit|orders?|receipts?|agreements?|contracts?|certificates?|documents?|files?|other|another|second|previous|last)\b/i
          .test(item.kind === "note" ? item.clause.replace(/\b(?:handwritten|written|pen|hand) ?notes?\b/i, "") : item.clause);
    });
}

/** For a question with several parts: the recognised ones no claim states, and whether every clause was recognised. */
export function coverage(question: string, claims: Stated[]) {
  const parts = requestedParts(question);
  const known = parts.filter((item) => item !== null);
  const several = known.length > 1;
  return {
    several, understood: known.length === parts.length,
    missing: several ? [...new Set(known.filter((item) => !claims.some((claim) => covers(item, claim))).map(({ label }) => label))].slice(0, 6) : [],
  };
}
