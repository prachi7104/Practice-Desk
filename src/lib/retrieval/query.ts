// These are general accounting and contract terms. Keep precise identifiers intact for exact matching.
export const vocabulary = [
  ["supplier", "seller", "vendor", "supplied", "provides", "distributor"],
  ["footwear", "shoes", "boots"],
  ["timber", "lumber", "wood"],
  ["manufacturer", "manufactured", "producer", "made"],
  ["gstin", "gst registration", "tax identifier", "tax id"],
  // The wordings extraction reads as an invoice's printed total.
  ["total", "grand total", "amount payable", "amount due", "balance due"],
  ["temperature controlled", "cold chain", "refrigerated", "chilled", "reefer"],
  ["delay", "delayed", "late", "lateness"],
  ["claim", "claims", "compensation", "remedy request"],
  ["deadline", "time limit", "cutoff", "how long", "how soon", "within", "days", "hours"],
  ["give notice", "notify", "report", "submit", "lodge", "file"],
  ["prevails", "override", "supersedes", "governs", "governing"],
];
export const stop = new Set("a an are as at be by can could did do does for from had has have how i in is it its me of on or our please say should show tell than that the their them there these they this to us was were what when where which who whose will with would you your".split(" "));

export function normalizeQuestion(question: string) {
  return question.normalize("NFC").toLowerCase().trim().replace(/\s+/gu, " ");
}

export function queryTerms(question: string) {
  const normalized = normalizeQuestion(question);
  const words = normalized.match(/[\p{L}\p{N}]+(?:[./_-][\p{L}\p{N}]+)*/gu) ?? [];
  const direct = [...new Set(words.filter((word) => !stop.has(word) && word.length <= 96))].slice(0, 35);
  const phrase = ` ${words.join(" ").replace(/[-_/]/g, " ")} `;
  // "suppliers" should expand like "supplier", so also try each word without a plural "s".
  const singular = ` ${words.map((word) => word.replace(/(?<=\p{L}{3})s$/u, "")).join(" ").replace(/[-_/]/g, " ")} `;
  const expanded = vocabulary.filter((group) => group.some((term) => phrase.includes(` ${term} `) || singular.includes(` ${term} `))).flat();
  // A role asked for in other words ("who sold", "who issued invoice X") still searches for that role's own wording.
  const { roles } = requestedParties(question);
  if (roles.includes("seller")) expanded.push(...vocabulary[0]);
  if (roles.includes("manufacturer")) expanded.push(...vocabulary[3]);
  const exact = direct.filter((word) => /\d/.test(word) && (/[^\d]/.test(word) || word.length > 5)).slice(0, 12);
  return { direct, expanded: [...new Set(expanded)].slice(0, 40), exact };
}

/** Requested roles reserve a few evidence slots inside the same BM25 results. */
export function requestedParties(question: string) {
  // The issuer of an invoice, bill or credit note is its seller. "Issued to" is the buyer, and other documents are issued by others.
  const issuer = /\b(?:issued|issuer)\b(?! to\b)/i.test(question) && /\b(?:invoices?|bills?|credit notes?)\b/i.test(question)
    && !/\b(?:purchase orders?|p\.?o\.?|certificates?|registrations?|notices?)\b/i.test(question);
  const seller = issuer || /\b(suppliers?|sellers?|vendors?|suppl(?:y|ied|ies)|distributors?|sold)\b/i.test(question);
  const manufacturer = /\b(manufactur\w*|producers?|made)\b/i.test(question);
  const roles = [
    ...(seller ? ["seller"] : []),
    ...(manufacturer ? ["manufacturer"] : []),
    ...(/\b(buyers?|purchasers?|bill to|billed to)\b/i.test(question) ? ["buyer"] : []),
    ...(/\b(registrants?|registration holders?)\b/i.test(question) ? ["registrant"] : []),
  ];
  const several = /\band\b|,/i.test(question) || /\b(suppliers|sellers|vendors|distributors)\b/i.test(question);
  return { roles, multipleSellers: seller && !manufacturer && several };
}

export const wantsDeadline = (question: string) => /\b(deadline|cut[- ]?off|time limit|how long|how soon|last chance|within (?:how many|\d+))\b/i.test(question);
export const wantsIdentifiers = (question: string) => /\b(gstins?|tax (?:id(?:entifiers?)?|registration)|registration numbers?)\b/i.test(question);
