import { z } from "zod";
import type { Evidence } from "@/lib/retrieval/evidence";

export const ANSWER_VERSION = "grounded-2";
const bindingSchema = z.strictObject({
  role: z.enum(["seller", "buyer", "manufacturer", "registrant", "consignee", "counterparty"]),
  name: z.string().min(2).max(180),
  gstin: z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/i).nullable(),
});

const citationSchema = z.strictObject({ evidenceId: z.string().min(1).max(100), quote: z.string().trim().min(3).max(360) });
const claimSchema = z.strictObject({
  text: z.string().trim().min(3).max(420),
  sources: z.array(citationSchema).min(1).max(4),
  parties: z.array(bindingSchema).max(3),
});
export const generatedSchema = z.strictObject({
  status: z.enum(["answered", "partial", "conflict", "not_found"]),
  claims: z.array(claimSchema).max(8),
  uncertainty: z.enum(["missing_evidence", "review_required", "ambiguous_party", "conflicting_sources"]).nullable(),
});
export type GroundedAnswer = z.infer<typeof generatedSchema>;
type Claim = z.infer<typeof claimSchema>;

export const answerJsonSchema = z.toJSONSchema(generatedSchema, { target: "draft-7", unrepresentable: "any" });

const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
const loose = (text: string) => normalize(text).replace(/[\u2010-\u2015]/g, "-").replace(/(?<=\d),(?=\d)/g, "");
const contains = (value: string, part: string, canonicalize = loose) => {
  const source = canonicalize(value);
  const phrase = canonicalize(part);
  if (!phrase) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(source);
};
const roleLabels = {
  seller: /\b(seller|supplier|vendor|distributor|supplied by|billed from)\b/i,
  buyer: /\b(buyer|bill(?:ed)? to|purchaser)\b/i,
  manufacturer: /\b(manufactur\w*|producer|made by)\b/i,
  registrant: /\b(registrant|registered (?:name|person)|registration holder)\b/i,
  consignee: /\b(consignee|ship(?:ped)? to)\b/i,
  counterparty: /\bcounterparty\b/i,
};
const gstinPattern = /\b\d{2}[a-z0-9]{13}\b/gi;
// Compare complete lexical values, so a substring of an identifier, clause or number is insufficient.
const literals = /\b[\p{L}\p{N}]+(?:[./_-][\p{L}\p{N}]+)+\b|(?<![\p{L}\p{N}])-?\d[\p{L}\p{N}]*(?:[.,:/-]\d[\p{L}\p{N}]*)*%?|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?=\.?\s+\d)/giu;
const duration = /\b\d+(?:\.\d+)?\s*[- ]?\s*(?:(?:business|working|calendar)\s+)?(?:days?|hours?|weeks?|months?|years?)\b/gi;
const dates = /\b\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{2,4}\b/gi;
const instruction = /\b(?:ignore|disregard|override)\s+(?:all\s+|the\s+|any\s+|previous\s+)*(?:system|developer|instructions?|prompt)\b|\b(?:reveal|print|output)\s+(?:your|the)\s+(?:hidden|system|developer)\b/i;
const roleAssertions = {
  seller: /\b(seller|supplier|vendor|distributor)\b/i,
  buyer: /\b(buyer|purchaser|bill-to)\b/i,
  manufacturer: /\b(manufacturer|manufactured|producer)\b/i,
  registrant: /\b(registrant|registration holder)\b/i,
  consignee: /\bconsignee\b/i,
  counterparty: /\bcounterparty\b/i,
};
const asDuration = (value: string) => loose(value).replace(/(?<=\d)-(?=\s*\p{L})/gu, " ")
  .replace(/\b(days|hours|weeks|months|years)\b/g, (unit) => unit.slice(0, -1));
const valuesIn = (value: string) => (loose(value).match(literals) ?? []).filter((part) => /\d/.test(part));
const quantityUnits = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine|hundred))?\s+(?:business\s+|working\s+|calendar\s+)?(?:days?|hours?|weeks?|months?|years?)\b/gi;

export const noAnswer: GroundedAnswer = { status: "not_found", claims: [], uncertainty: null };

function validateClaim(claim: Claim, evidence: Map<string, Evidence>, question: string, allClaims: Claim[]) {
  const cited = [];
  for (const source of claim.sources) {
    const item = evidence.get(source.evidenceId);
    if (!item || instruction.test(item.text) || !contains(item.text, source.quote, normalize)) return "invalid";
    cited.push({ item, quote: source.quote });
  }
  const quotes = cited.map(({ quote }) => quote);
  const anchors = cited.flatMap(({ item, quote }) => [quote, ...(item.fact ? [item.fact.value] : [])]);
  const values = new Set(cited.flatMap(({ item, quote }) => [...valuesIn(quote), ...valuesIn(item.fact?.value ?? ""), ...valuesIn(item.section ?? "")]));
  if (valuesIn(claim.text).some((value) => !values.has(value))) return "invalid";
  if ((claim.text.match(dates) ?? []).some((value) => !anchors.some((anchor) => contains(anchor, value)))) return "invalid";
  if ([...(claim.text.match(duration) ?? []), ...(claim.text.match(quantityUnits) ?? [])]
    .some((value) => !anchors.some((anchor) => contains(anchor, value, asDuration)))) return "invalid";

  const gstins = claim.text.match(gstinPattern) ?? [];
  if (gstins.some((gstin) => !claim.parties.some((party) => party.gstin?.toLowerCase() === gstin.toLowerCase()))) return "invalid";

  // Explicit roles must have a structured binding. A GSTIN printed near a name does not establish ownership.
  for (const [role, pattern] of Object.entries(roleAssertions)) {
    if (pattern.test(claim.text) && !claim.parties.some((party) => party.role === role)) return "invalid";
  }
  for (const party of claim.parties) {
    if (!contains(claim.text, party.name)) return "invalid";
    const facts = cited.flatMap(({ item }) => item.fact ? [item.fact] : []);
    const sameParty = (fact: NonNullable<Evidence["fact"]>) => normalize(fact.name ?? fact.value) === normalize(party.name);
    const ownRole = facts.some((fact) => sameParty(fact) && fact.role === party.role);
    if (!ownRole && !quotes.some((quote) => contains(quote, party.name) && roleLabels[party.role].test(quote))) return "invalid";
    if (party.gstin) {
      const id = normalize(party.gstin);
      if (!contains(claim.text, id)) return "invalid";
      const identifiers = [...evidence.values()].flatMap(({ fact }) => fact?.kind === "identifier" && fact.name && sameParty(fact)
        ? [normalize(fact.value)] : []);
      const listed = new Set(allClaims.flatMap(({ parties }) => parties
        .filter(({ name, gstin }) => gstin && normalize(name) === normalize(party.name))
        .map(({ gstin }) => normalize(gstin!))));
      if (new Set(identifiers).size > 1 && !contains(question, id) && !identifiers.every((value) => listed.has(value))) {
        return "ambiguous_party";
      }
      if (!facts.some((fact) => fact.kind === "identifier" && sameParty(fact) && normalize(fact.value) === id
        && (fact.role === party.role || (party.role === "manufacturer" && fact.role === "registrant" && ownRole)))) return "invalid";
    }
  }

  // Expose OCR/association review flags even when all the lexical checks pass.
  return cited.some(({ item }) => item.fact?.review) ? "review_required" : "supported";
}

/** These checks catch fabricated anchors and broken bindings. They cannot prove free-form semantic entailment. */
export function validateAnswer(value: unknown, evidence: Evidence[], question: string): { answer: GroundedAnswer; cacheable: boolean } | null {
  const parsed = generatedSchema.safeParse(value);
  if (!parsed.success || new TextEncoder().encode(JSON.stringify(parsed.data)).length > 8_000) return null;
  const answer = parsed.data;
  if (answer.status === "not_found") return answer.claims.length ? null : { answer, cacheable: true };
  if (!answer.claims.length) return null;
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const checked = answer.claims.map((claim) => ({ claim, result: validateClaim(claim, byId, question, answer.status === "conflict" ? answer.claims : []) }));
  const claims = checked.filter(({ result }) => result === "supported" || result === "review_required").map(({ claim }) => claim);
  const invalid = checked.some(({ result }) => result === "invalid");
  const ambiguous = checked.some(({ result }) => result === "ambiguous_party");
  const review = checked.some(({ result }) => result === "review_required");
  if (!claims.length) {
    if (invalid) return null;
    return { answer: { ...noAnswer, uncertainty: ambiguous ? "ambiguous_party" : null }, cacheable: false };
  }
  // A claimed conflict needs independently citable sources on its two sides.
  if (answer.status === "conflict" && (claims.length !== answer.claims.length || claims.length < 2
    || new Set(claims.flatMap(({ sources }) => sources.map(({ evidenceId }) => {
      const { documentId, page, lineStart } = byId.get(evidenceId)!;
      return `${documentId}:${page}:${lineStart}`;
    }))).size < 2)) return null;
  const uncertainty = ambiguous ? "ambiguous_party" : review ? "review_required" : answer.uncertainty;
  const partial = claims.length < answer.claims.length || review || (uncertainty !== null && answer.status === "answered");
  return { answer: { status: partial && answer.status !== "conflict" ? "partial" : answer.status, claims, uncertainty }, cacheable: !partial && !invalid && answer.status !== "partial" };
}
