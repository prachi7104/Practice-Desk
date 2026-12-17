import { MAX_EVIDENCE, evidenceSchema, type Candidate, type Evidence } from "./evidence";
import { normalizeQuestion, requestedParties, wantsIdentifiers } from "./query";

const MAX_CONTENT = 9_200;
const withoutRanking = evidenceSchema.strip();

export function assembleEvidence(candidates: Candidate[], question = ""): Evidence[] {
  const selected: Candidate[] = [];
  const ranked = candidates.filter((candidate) => !candidate.bridge);
  const linked = candidates.filter((candidate) => candidate.bridge);
  let contentSize = 0;
  let encodedSize = 0;
  const encoder = new TextEncoder();

  const take = (item: Candidate) => {
    if (selected.length === MAX_EVIDENCE) return;
    const size = item.text.length + (item.context?.length ?? 0) + (item.section?.length ?? 0)
      + (item.fact?.value.length ?? 0) + (item.fact?.name?.length ?? 0);
    const bytes = encoder.encode(JSON.stringify(item)).length;
    if (contentSize + size > MAX_CONTENT || encodedSize + bytes > 23_000 || selected.some((prior) => overlaps(prior, item))) return;
    selected.push(item);
    contentSize += size;
    encodedSize += bytes;
  };

  // Keep distinct registrations when the question names their shared entity.
  if (wantsIdentifiers(question)) {
    const named = normalizeQuestion(question);
    for (const item of [...ranked, ...linked]) {
      const fact = item.fact;
      if (fact?.kind === "identifier" && fact.name && /^\d{2}[a-z0-9]{13}$/i.test(fact.value)
        && named.includes(normalizeQuestion(fact.name))
        && !selected.some((prior) => prior.fact?.value === fact.value && prior.fact.name === fact.name)) take(item);
    }
  }

  // Keep the leading result and the facts needed for explicitly requested roles.
  const { roles, multipleSellers } = requestedParties(question);
  ranked.slice(0, 1).forEach(take);
  for (const role of roles) {
    const parties = ranked.filter((item) => item.fact?.kind === "party" && item.fact.role === role);
    const limit = role === "seller" && multipleSellers ? 3 : 1;
    const names = new Set<string>();
    for (const item of parties) {
      const name = item.fact!.value.toLowerCase();
      if (names.has(name)) continue;
      take(item);
      names.add(name);
      if (names.size === limit) break;
    }
  }
  if (roles.includes("manufacturer")) {
    const manufacturer = selected.find(({ fact }) => fact?.role === "manufacturer" && fact.kind === "party")?.fact;
    if (manufacturer) {
      const matches = [...linked, ...ranked].filter(({ fact }) => fact?.kind === "identifier"
        && fact.role === "registrant" && fact.name?.toLowerCase() === manufacturer.value.toLowerCase());
      const seen = new Set<string>();
      for (const item of matches) {
        if (seen.has(item.fact!.value)) continue;
        take(item);
        seen.add(item.fact!.value);
        if (seen.size === 2) break;
      }
    }
  }
  linked.slice(0, 2).forEach(take);
  if (ranked[0]) ranked.filter((item) => item.documentId !== ranked[0].documentId).slice(0, 1).forEach(take);
  ranked.forEach(take);
  linked.forEach(take);

  return selected.map((item) => withoutRanking.parse(item));
}

function overlaps(a: Candidate, b: Candidate) {
  if (a.id === b.id) return true;
  if (a.documentId !== b.documentId || a.page !== b.page) return false;
  // A structured association and its literal source can both matter. Never merge different roles or values.
  if (a.fact || b.fact) {
    return !!a.fact && !!b.fact && a.fact.role === b.fact.role && a.fact.value === b.fact.value && a.fact.name === b.fact.name;
  }
  if (a.text === b.text) return true;
  if (a.lineStart === null || a.lineEnd === null || b.lineStart === null || b.lineEnd === null) return false;
  const overlap = Math.min(a.lineEnd, b.lineEnd) - Math.max(a.lineStart, b.lineStart) + 1;
  return overlap > 0 && overlap / Math.max(a.lineEnd - a.lineStart + 1, b.lineEnd - b.lineStart + 1) >= 0.8
    && (a.text.includes(b.text) || b.text.includes(a.text));
}
