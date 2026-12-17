// The document's names, identifiers and key values as separate statements. Each says whose it is and where it
// was read, so "the seller's GSTIN" can be answered without guessing from nearby text.
import type { Extraction, Field, Source } from "./schema";

export type Fact = {
  seq: number; kind: "party" | "identifier" | "reference" | "date" | "amount"; role: string; name: string | null; value: string;
  page: number; line: number | null; box: Source["box"]; review: boolean;
};
const MAX_FACTS = 1000;

export function buildFacts(extraction: Extraction): Fact[] {
  const facts: Fact[] = [];
  const add = (kind: Fact["kind"], role: string, { value, source, review }: Field, name: string | null = null) => {
    if (!value || !source || facts.length >= MAX_FACTS) return;
    facts.push({ seq: facts.length + 1, kind, role, name, value, page: source.page, line: source.line, box: source.box, review });
  };
  for (const { role, name, gstin } of extraction.parties) {
    add("party", role, name);
    add("identifier", role, gstin, name.value);
  }
  for (const { label, field } of extraction.references) add("reference", label, field);
  const { invoice, registration, register } = extraction;
  if (invoice) {
    const kind = extraction.type === "credit_note" ? "credit note" : "invoice";
    add("reference", `${kind} number`, invoice.number);
    add("reference", "original invoice number", invoice.originalInvoice);
    add("date", `${kind} date`, invoice.date);
    for (const { label, value, source, review, kind: what } of invoice.totals) if (what !== "page_subtotal") add("amount", label, { value, source, review });
  }
  if (registration) {
    add("party", "trade name", registration.tradeName);
    add("reference", "registration status", registration.status);
    add("date", "registration effective from", registration.effectiveFrom);
  }
  if (register) {
    // Each counterparty once per GSTIN, at its first row. The rows themselves are kept in the extraction.
    const at = (role: string) => register.columns.findIndex((column) => column.role === role);
    const [party, gstin] = [at("counterparty"), at("gstin")];
    const seen = new Set<string>();
    for (const { cells, source } of register.rows) {
      const [name, id] = [cells[party] ?? null, cells[gstin] ?? null];
      const key = `${name}|${id}`;
      if (!name || seen.has(key)) continue;
      seen.add(key);
      add("party", "counterparty", { value: name, source, review: false });
      add("identifier", "counterparty", { value: id, source, review: false }, name);
    }
  }
  return facts;
}
