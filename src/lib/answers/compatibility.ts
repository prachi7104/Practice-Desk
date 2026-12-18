// Question-to-evidence compatibility. Source verification proves a sentence or fact exists; these checks ask whether it
// can answer this question. They use general language only. When compatibility cannot be shown, the caller withholds
// the answer and the ranked evidence is shown instead.
import type { Evidence } from "@/lib/retrieval/evidence";
import { stop, vocabulary, wantsDeadline } from "@/lib/retrieval/query";
import { canonicalWording } from "./source-wording";

const deadlineGroup = vocabulary.findIndex((group) => group.includes("deadline"));
// Words that say a rule exists or name a time limit, but not what the rule is about.
const generic = new Set([...stop, "must", "shall", "may", "agree", "agreed", "agrees", "parties", "received", "receive",
  "required", "require", "requires", "rule", "rules", "apply", "applies", "any", "all", "each", "every", "time", "limit",
  "long", "soon", "last", "chance", "period", "due", "calendar", "business", "working", "day", "hour", "week", "month", "year",
  "operative", "requirement", "section", "clause", "schedule", "paragraph", "also", "not", "into", "after", "before", "then",
  "there", "here", "being", "been", "such", "only", "per", "under", "over", "about"]);

const words = (text: string) => ` ${canonicalWording(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const singular = (word: string) => word.length > 4 ? word.replace(/s$/u, "") : word;

/** Vocabulary groups as `#n`, and other content words in singular form. Numbers are left out: values are not subjects. */
export function concepts(text: string) {
  const padded = words(text);
  const tokens = padded.trim().split(" ").filter(Boolean);
  const singularPadded = ` ${tokens.map(singular).join(" ")} `;
  const found = new Set<string>();
  vocabulary.forEach((group, index) => {
    if (group.some((term) => {
      const phrase = ` ${term.replace(/[-_/]/g, " ")} `;
      return padded.includes(phrase) || singularPadded.includes(phrase);
    })) found.add("#" + index);
  });
  for (const token of tokens) {
    if (/^\d/u.test(token) || token.length < 3) continue;
    const group = vocabulary.findIndex((terms) => terms.includes(token) || terms.includes(singular(token)));
    if (group >= 0) found.add("#" + group);
    else if (!generic.has(token) && !generic.has(singular(token))) found.add(singular(token));
  }
  return found;
}

/** Concepts that say what something is about, not merely that it is a deadline or a rule. */
export function subjects(text: string) {
  return new Set([...concepts(text)].filter((concept) => concept !== "#" + deadlineGroup));
}
const overlaps = (a: Set<string>, b: Set<string>) => [...a].some((value) => b.has(value));

/** The sentence, or its heading, shares what the question is about. Null when the question names no subject. */
export function sharesSubject(question: string, sentence: string, section: string | null) {
  const asked = subjects(question);
  if (!asked.size) return null;
  return overlaps(asked, subjects(sentence)) || overlaps(asked, subjects(section ?? ""));
}

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const sentencesOf = (text: string) => Array.from(segmenter.segment(text.replace(/\s+/g, " ").trim()), ({ segment }) => segment.trim());
const precedence = /\b(?:overrides?|overridden|supersedes?|superseded|prevails?\s+over|takes?\s+precedence\s+over|replaces|amends?|amended|in\s+place\s+of)\b/i;
const reference = /\b(?:sections?|clauses?|schedules?|paragraphs?|parts?|articles?)\s+(\d+(?:\.\d+)*)/gi;
const number = (value: string) => value.split(".").map((part) => String(Number(part))).join(".");

/** Section numbers in a heading path such as "01. Scope › 1.2 Operative requirement": ["1", "1.2"]. */
export function sectionNumbers(section: string | null) {
  return (section ?? "").split("›").flatMap((part) => part.trim().match(/^(\d+(?:\.\d+)*)\b/)?.[1] ?? []).map(number);
}

/** Section numbers another item of the same document says it overrides, supersedes or amends. */
function precedenceTargets(item: Evidence) {
  return sentencesOf(item.text).filter((sentence) => precedence.test(sentence))
    .flatMap((sentence) => [...sentence.matchAll(reference)].map((match) => number(match[1]!)));
}

const refers = (targets: string[], item: Evidence) => sectionNumbers(item.section)
  .some((value) => targets.some((target) => value === target || value.startsWith(target + ".")));

/**
 * True when evidence from the same document explicitly overrides this item's section, and the overriding clause's own
 * qualifiers (words it has that the overridden clause lacks) match the question. The general rule then does not
 * answer the question; a question about the general case still gets it.
 */
export function overriddenFor(question: string, item: Evidence, evidence: Iterable<Evidence>) {
  const asked = subjects(question);
  for (const other of evidence) {
    if (other.id === item.id || other.fact || other.documentId !== item.documentId) continue;
    if (!refers(precedenceTargets(other), item)) continue;
    const scope = sentencesOf(other.text).filter((sentence) => !precedence.test(sentence)).join(" ");
    const general = subjects(item.text + " " + (item.section ?? ""));
    const qualifiers = [...subjects(scope + " " + (other.section ?? ""))].filter((concept) => !general.has(concept));
    if (qualifiers.some((concept) => asked.has(concept))) return true;
  }
  return false;
}

/** Either item states precedence, or another item says one overrides or amends the other's section. */
export function precedenceBetween(a: Evidence, b: Evidence, evidence: Iterable<Evidence>) {
  if (precedence.test(a.text) || precedence.test(b.text)) return true;
  for (const other of evidence) {
    const targets = precedenceTargets(other);
    if ((other.documentId === a.documentId && refers(targets, a)) || (other.documentId === b.documentId && refers(targets, b))) return true;
  }
  return false;
}

const auxiliary = /^\s*(?:does|do|did|is|are|was|were|can|could|may|might|must|should|will|would|has|have|had)\b/i;
const time = /\b\d+(?:\.\d+)? (?:calendar |business |working )?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b|\b\d{4}-\d{2}-\d{2}\b/;
const money = /(?:₹|\brs\.?|\binr\b|\busd\b|\$|€|£)\s*\d|\b\d[\d,]*\.\d{2}\b|\b\d[\d,]*\s*(?:inr|rupees|dollars|euros)\b/i;
const asksAmount = /\b(?:how much|amounts?|penalt(?:y|ies)|fees?|prices?|costs?|charges?|revenue|turnover|totals?|sums?|values?|payable|owed?)\b/i;

/** The kind of answer a "what/when/how" question asks for, when it can be told reliably. Yes/no questions ask for none. */
export function requestedType(question: string): "time" | "amount" | null {
  if (auxiliary.test(question)) return null;
  if (wantsDeadline(question)) return "time";
  return asksAmount.test(question) ? "amount" : null;
}

/** At least one claim must be of the requested kind: a time limit or date, or a money amount. */
export function answersType(question: string, claims: { text: string; kind?: string }[]) {
  const type = requestedType(question);
  if (!type) return true;
  return claims.some(({ text, kind }) => type === "time"
    ? kind === "date" || time.test(canonicalWording(text))
    : kind === "amount" || money.test(text));
}

export const asksAboutHandwriting = (question: string) => /handwrit|annotat|scribbl|\b(?:pen|hand|written) ?notes?\b|\bnotes? (?:written|in pen|by hand)\b|handwritten note/i.test(question);

/** A party fact names someone, so it answers only questions that ask who, which party, or for a name. */
export function asksForParty(question: string) {
  return /\b(?:who|whom|whose)\b/i.test(question)
    || /\b(?:which|what)\s+(?:[\p{L}-]+\s+){0,2}?(?:compan(?:y|ies)|part(?:y|ies)|firms?|business(?:es)?|entit(?:y|ies)|suppliers?|sellers?|vendors?|distributors?|manufacturers?|makers?|producers?|buyers?|purchasers?|registrants?|consignees?)\b/iu.test(question)
    || /\b(?:name|names|named|list|identify)\b/i.test(question);
}

/** "Pine Studio's GSTIN" or "the GSTIN of Pine Studio": the capitalised party a tax identifier question names, if any. */
export function identifierSubject(question: string) {
  const owner = "((?:[A-Z][\\p{L}\\p{N}&.-]*\\s+){0,5}[A-Z][\\p{L}\\p{N}&.-]*)";
  const noun = "(?:[Gg][Ss][Tt][Ii][Nn]s?|[Tt]ax [Ii][Dd]\\w*|[Rr]egistration [Nn]umbers?)";
  const match = question.match(new RegExp(owner + "['’]s?\\s+(?:[\\p{L}-]+\\s+){0,2}?" + noun + "\\b", "u"))
    ?? question.match(new RegExp("\\b" + noun + "\\s+(?:of|for|belonging to)\\s+" + owner, "u"));
  const name = match?.[1]?.trim();
  return name && /\p{Lu}/u.test(name[0] ?? "") && !/^(?:the|a|an|its|their|our|this|that)$/i.test(name) ? name : null;
}

const nameTokens = (value: string) => words(value).trim().split(" ").filter((token) => token && !["the", "m/s", "ms"].includes(token));
/** Every word of the shorter name appears in the longer one. */
export function sameParty(a: string, b: string) {
  const [x, y] = [nameTokens(a), nameTokens(b)];
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length > 0 && short.every((token) => long.includes(token));
}
