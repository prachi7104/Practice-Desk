// Compares what a document says with itself. A check runs only when the meaning of every number in it is known,
// and it never changes a printed value: the calculated one is reported beside it.
import type { StoredPage } from "@/lib/processing/contract";
import { add, compare, decimal, magnitude, money, multiply, negate, readNumber, type Decimal } from "./decimal";
import { clip } from "./reading";
import type { Extraction, Field, Source, Total, Warning } from "./schema";
import { GSTIN } from "./vocabulary";

const CENT = decimal("0.01");
const sum = (values: string[]) => add(...values.map(decimal));
const differs = (a: Decimal, b: Decimal, allowed: Decimal = CENT) => compare(magnitude(add(a, negate(b))), allowed) > 0;
const review = (code: string, message: string, sources: (Source | null)[], numbers: Pick<Warning, "reported" | "calculated" | "difference"> = {}): Warning => ({ code, severity: "review", message, sources: sources.filter((source) => source !== null).slice(0, 10), ...numbers });
const info = (...args: Parameters<typeof review>): Warning => ({ ...review(...args), severity: "info" });
const mismatch = (reported: string, calculated: Decimal) => ({ reported, calculated: money(calculated), difference: money(add(decimal(reported), negate(calculated))) });

/** Parts of the page a person should look at, whatever kind of document it is. */
export function checkText(extraction: Extraction, pages: StoredPage[]): Warning[] {
  const found: Warning[] = [];
  for (const { text, source } of extraction.annotations) {
    found.push(text === null
      ? review("illegible", "There is a mark or text here that could not be read.", [source])
      : review("handwriting", `Handwritten or added note: “${clip(text, 200)}”. Check it against the original.`, [source]));
  }
  for (const page of pages) {
    const place = { page: page.page, line: null, box: null, text: "" };
    for (const table of page.content.tables) {
      const source = { ...place, box: table.box, ...(table.approx && { approx: true as const }), text: clip(table.columns.join("  ")) };
      if (table.hand) found.push(review("handwritten_table", "This table was filled in by hand. Check its entries against the original.", [source]));
    }
    for (const warning of page.warnings) {
      const source = { ...place, line: warning.line ?? null, box: warning.box ?? null };
      if (warning.code === "signature_not_read") found.push(info("signature_not_read", "A digital signature on this page was not checked.", [source]));
      if (warning.code === "picture_skipped") found.push(info("picture_skipped", "A picture here has no text that could be found.", [source]));
      if (warning.code === "orientation_unsure") found.push(review("orientation_unsure", "It was unclear which way up this page is. Check its text against the original.", [source]));
      if (warning.code === "unread_area") found.push(review("unread_area", "There seems to be something here that isn't in the text. Check the original.", [{ ...source, approx: true }]));
      if (warning.code === "box_dropped") found.push(info("box_dropped", "The exact place of some text on this page is unknown.", [source]));
    }
  }
  if (extraction.type === "other") found.push(info("type_unknown", "This isn't a kind of document whose fields can be read. Its text and tables were kept.", [extraction.title.source]));
  for (const { role, name, gstin } of extraction.parties) {
    if (gstin.value && !GSTIN.test(gstin.value)) found.push(info("gstin_format", `The ${role}'s GSTIN “${clip(gstin.value, 40)}” doesn't have the standard 15-character format.`, [gstin.source]));
    if (name.value && name.review) found.push(review("party_unsure", `The ${role} was taken to be “${clip(name.value, 100)}”, but no label says so.`, [name.source]));
  }
  // The same GSTIN under two names, or one role with two names, may be legitimate. It is worth a look.
  for (const party of extraction.parties) {
    const other = extraction.parties.find((next) => next !== party && next.role === party.role);
    if (other && extraction.parties.indexOf(party) < extraction.parties.indexOf(other)) {
      found.push(review("party_conflict", `Two names are given for the ${party.role}: “${clip(party.name.value ?? "", 80)}” and “${clip(other.name.value ?? "", 80)}”.`, [party.name.source, other.name.source]));
    }
    const shared = extraction.parties.find((next) => next.gstin.value && next.gstin.value === party.gstin.value && next.name.value?.toLowerCase() !== party.name.value?.toLowerCase());
    if (shared && extraction.parties.indexOf(party) < extraction.parties.indexOf(shared)) {
      found.push(review("gstin_shared", `“${clip(party.name.value ?? "", 80)}” and “${clip(shared.name.value ?? "", 80)}” have the same GSTIN here.`, [party.gstin.source, shared.gstin.source]));
    }
  }
  if (extraction.registration) {
    const { legalName, gstin } = extraction.registration;
    if (!legalName.value) found.push(review("missing_field", "No legal name was found.", []));
    if (!gstin.value) found.push(review("missing_field", "No GSTIN was found.", []));
  }
  return found;
}

export function checkInvoice(extraction: Extraction): Warning[] {
  const { invoice } = extraction;
  if (!invoice) return [];
  const found: Warning[] = [];
  const needed: [string, Field][] = [["seller", extraction.parties.find(({ role }) => role === "seller")?.name ?? { value: null, review: false, source: null }],
    [extraction.type === "credit_note" ? "credit note number" : "invoice number", invoice.number], ["date", invoice.date], ["currency", invoice.currency], ["total", invoice.total]];
  if (extraction.type === "credit_note") needed.push(["original invoice number", invoice.originalInvoice]);
  for (const [name, { value, review: unsure, source }] of needed) {
    if (value === null) found.push(review("missing_field", `No ${name} was found.`, []));
    else if (unsure && name !== "seller") found.push(review("ambiguous_field", `The ${name} isn't certain. It was read as “${clip(value, 80)}”.`, [source]));
  }
  if (invoice.items.length === 0) found.push(review("no_items", "No line items were found.", []));

  // Each row: quantity times price. The price is printed rounded, so allow half its last digit per unit.
  for (const item of invoice.items) {
    const [quantity, price, amount] = [readNumber(item.quantity), readNumber(item.unitPrice), readNumber(item.amount)];
    if (item.amount !== null && amount === null) { item.review = true; found.push(review("unreadable_amount", `This row's amount “${clip(item.amount, 40)}” isn't a number.`, [item.source])); }
    if (item.amount === null && quantity !== null && price !== null) { item.review = true; found.push(review("missing_amount", "This row has a quantity and a price but no amount.", [item.source])); }
    if (quantity === null || price === null) continue;
    let expected = multiply(decimal(quantity), decimal(price));
    // A credit note may print a returned line as a negative amount against a positive quantity and price.
    if (extraction.type === "credit_note" && amount !== null && decimal(amount).units < 0n && expected.units > 0n) expected = negate(expected);
    const percent = /^(\d+(?:\.\d+)?)\s*%$/.exec(item.discount ?? "")?.[1];
    const off = percent ? multiply(expected, multiply(decimal(percent), decimal("0.01"))) : readNumber(item.discount);
    if (item.discount !== null && off === null) continue; // a discount in words cannot be checked
    if (off) expected = add(expected, negate(typeof off === "string" ? magnitude(decimal(off)) : off));
    item.calculatedAmount = money(expected);
    if (amount === null) continue;
    const { scale } = decimal(price);
    const allowed = add(CENT, multiply(magnitude(decimal(quantity)), { units: 5n, scale: scale + 1 }));
    if (differs(decimal(amount), expected, allowed)) {
      item.review = true;
      found.push(review("line_mismatch", "Quantity times price doesn't give this row's amount.", [item.source], mismatch(amount, expected)));
    }
  }
  return [...found, ...checkTotals(extraction)];
}

function checkTotals({ invoice }: Extraction): Warning[] {
  const { items, totals, total } = invoice!;
  const found: Warning[] = [];
  const of = (kind: Total["kind"]) => totals.filter((entry) => entry.kind === kind);
  const amounts = items.map(({ amount }) => readNumber(amount));
  const complete = amounts.length > 0 && amounts.every((amount) => amount !== null);
  const rows = complete ? sum(amounts as string[]) : null;

  // A page's own subtotal covers that page's rows and is never compared with the invoice total.
  for (const subtotal of of("page_subtotal")) {
    const own = items.filter(({ source }) => source.page === subtotal.source.page).map(({ amount }) => readNumber(amount));
    if (own.length === 0 || own.some((amount) => amount === null) || /forward|\b[bc]\/f\b/i.test(subtotal.label)) continue;
    const expected = sum(own as string[]);
    if (differs(decimal(subtotal.value), expected)) found.push(review("page_subtotal_mismatch", `The rows on page ${subtotal.source.page} don't add up to its subtotal.`, [subtotal.source], mismatch(subtotal.value, expected)));
  }
  const [net] = of("net");
  if (net && rows && differs(decimal(net.value), rows)) {
    found.push(review("net_mismatch", `The ${items.length} rows don't add up to “${net.label}”.`, [net.source], mismatch(net.value, rows)));
  }
  if (total.value === null) return found;
  const printed = decimal(total.value);
  const base = net ? decimal(net.value) : rows;
  if (!base) {
    found.push(info("total_unchecked", "The total couldn't be checked, because not every row has a readable amount.", [total.source]));
    return found;
  }
  const extra = [...of("tax"), ...of("charge"), ...of("rounding")];
  // A discount is taken off whether or not it was printed with a minus sign. A credit note's is the reverse.
  const sign = base.units < 0n ? 1n : -1n;
  const discounts = of("discount").map(({ value }) => ({ ...magnitude(decimal(value)), units: magnitude(decimal(value)).units * sign }));
  const expected = add(base, ...extra.map(({ value }) => decimal(value)), ...discounts);
  if (!differs(printed, expected)) return found;
  const parts = [net?.source ?? null, ...extra.map(({ source }) => source), total.source];
  // Rounding the final total to a whole unit, without saying so, is common practice.
  if (printed.units % 10n ** BigInt(printed.scale) === 0n && !differs(printed, expected, decimal("0.50")) && of("rounding").length === 0) {
    found.push(info("total_rounded", "The printed total was rounded to a whole amount.", parts, mismatch(total.value, expected)));
    return found;
  }
  const made = [net ? `“${net.label}”` : "the rows", ...extra.map(({ label }) => `“${label}”`), ...of("discount").map(({ label }) => `“${label}”`)];
  found.push(review("total_mismatch", `The printed total doesn't equal ${clip(made.join(" plus "), 300)}.`, parts, mismatch(total.value, expected)));
  return found;
}

export function checkRegister({ register }: Extraction): Warning[] {
  if (!register) return [];
  const found: Warning[] = [];
  const column = (role: string) => register.columns.findIndex((entry) => entry.role === role);
  const [taxable, tax, gross] = [column("taxable"), column("tax"), column("gross")];
  for (const { cells, source } of register.rows) {
    const [a, b, c] = [taxable, tax, gross].map((at) => (at === -1 ? null : readNumber(cells[at])));
    if (!a || !b || !c) continue;
    const expected = add(decimal(a), decimal(b));
    if (differs(decimal(c), expected)) found.push(review("row_mismatch", "Taxable value plus tax doesn't give this row's gross amount.", [source], mismatch(c, expected)));
  }
  if (register.statedRows !== null && register.statedRows !== register.rows.length) {
    found.push(review("rows_missing", `The document says it has ${register.statedRows} rows, but ${register.rows.length} were read.`, []));
  }
  return found.slice(0, 200);
}
