import { describe, expect, it } from "vitest";
import { extract } from "@/lib/extraction/extract";
import { buildFacts } from "@/lib/extraction/facts";
import { extractionSchema } from "@/lib/extraction/schema";
import { readNumber } from "@/lib/extraction/decimal";
import { upgradeContent, type StoredPage } from "@/lib/processing/contract";
import { buildPassages } from "@/lib/processing/passages";
import { reader } from "@/lib/processing/reader";
import { studioInvoice, worksInvoice } from "../layouts";
import { storedPage } from "../pages";
import { makePdf } from "../pdf";

const read = (...pages: StoredPage[]) => extractionSchema.parse(extract(pages));
const codes = (pages: StoredPage[]) => read(...pages).warnings.filter(({ severity }) => severity === "review").map(({ code }) => code);
async function readFile(bytes: Uint8Array) {
  const document = await reader.open({ bytes, mediaType: "application/pdf" }, { maxPages: 60, model: () => { throw new Error("a digital PDF needs no model"); } });
  const pages: StoredPage[] = [];
  for (let page = 1; page <= document.pageCount; page += 1) pages.push({ page, ...(await document.readPage(page, Infinity)) });
  await document.close();
  return pages;
}

const COLUMNS = ["Description", "Qty", "Unit price", "Amount"];
const invoice = (rows: (string | null)[][], totals: string[], head: string[] = []) => storedPage(1,
  ["TAX INVOICE", "Invoice No: AB-1", "Invoice Date: 2026-01-31", "Currency: INR", "Supplier: Alder Works", "Buyer: Birch Stores", ...head], { columns: COLUMNS, rows }, totals);

describe("layouts unlike the supplied samples", () => {
  it("reads right-aligned numbers, wrapped descriptions, and a table carried on without its headings", async () => {
    const { bytes, expected } = studioInvoice();
    const pages = await readFile(bytes);
    const result = read(...pages);
    expect(result).toMatchObject({ type: "invoice", invoice: { number: { value: expected.number }, date: { value: expected.date }, currency: { value: expected.currency }, total: { value: expected.total } } });
    expect(result.invoice!.items.map(({ description, quantity, unitPrice, amount }) => [description, quantity, unitPrice, amount])).toEqual(expected.rows);
    expect(result.invoice!.items.at(-1)!.source).toMatchObject({ page: 2, line: 3 });
    // Only a letterhead names the seller, so it is offered for checking rather than stated.
    expect(result.parties).toMatchObject([{ role: "seller", name: { value: expected.seller, review: true } }, { role: "buyer", name: { value: expected.buyer, review: false } }]);
    expect(result.warnings.map(({ code }) => code)).toEqual(["party_unsure"]); // discount, delivery and tax all add up
  });

  it("reads centred columns in a ruled table, keeping gaps and stated zeros apart", async () => {
    const { bytes, expected } = worksInvoice();
    const result = read(...await readFile(bytes));
    expect(result.invoice!.items.map((item) => [item.sku, item.description, item.quantity, item.unit, item.unitPrice, item.discount, item.amount])).toEqual(expected.rows);
    expect(result).toMatchObject({ type: "invoice", invoice: { number: { value: expected.number }, currency: { value: expected.currency }, total: { value: expected.total } } });
    expect(result.parties.map(({ role, name }) => [role, name.value])).toEqual([["seller", expected.seller], ["buyer", expected.buyer], ["consignee", expected.consignee], ["manufacturer", expected.manufacturer]]);
    // "02.05.2026" could be February or May. It is kept as printed and not guessed.
    expect(result.invoice!.date).toMatchObject({ value: "02.05.2026", review: true });
    expect(result.warnings).toMatchObject([{ code: "ambiguous_field" }, { code: "line_mismatch", reported: "64.00", calculated: "54.00", difference: "10.00", sources: [{ page: 1, line: 17 }] }]);
  });
});

describe("labels and values far apart", () => {
  const at = (x: number, y: number, text: string) => ({ x, y, text });
  it("pairs a label column with a value column on the same row", async () => {
    const pages = await readFile(makePdf([{ text: [
      at(50, 60, "Certificate of GST Registration"),
      at(50, 120, "Legal Name"), at(280, 120, "Quarrystone Pottery LLP"),
      at(50, 140, "GSTIN"), at(280, 140, "19AAQFQ1188D1ZB"),
      at(50, 160, "Registration status"), at(280, 160, "Active"),
    ] }]));
    const result = read(...pages);
    expect(result).toMatchObject({ type: "gst_registration", registration: {
      legalName: { value: "Quarrystone Pottery LLP" }, gstin: { value: "19AAQFQ1188D1ZB" }, status: { value: "Active" } } });
    // The citation points at the line that prints the value.
    expect(result.registration!.gstin.source).toMatchObject({ page: 1, text: "19AAQFQ1188D1ZB" });
  });
  it("leaves a label empty when the line beside it is another label or a value of the wrong kind", async () => {
    const pages = await readFile(makePdf([{ text: [
      at(50, 60, "TAX INVOICE"), at(50, 80, "Supplier: Fennel Looms"),
      at(50, 120, "Invoice Date"), at(300, 120, "Delivery note"), at(450, 120, "DN-4471"),
      at(50, 140, "GSTIN"), at(300, 140, "Pending"),
      at(50, 160, "Invoice No."), at(300, 160, "Marta Quill"),
    ] }]));
    const { invoice, parties } = read(...pages);
    expect(invoice!.date.value).toBeNull();
    expect(invoice!.number.value).toBeNull();
    expect(parties.flatMap(({ gstin }) => gstin.value ? [gstin.value] : [])).toEqual([]);
  });
  it("reads a total printed under the quantity column as a total, not as an item", () => {
    const result = read(storedPage(1, ["CREDIT NOTE", "Credit note no: CN-31", "Date: 2026-03-04", "Currency: INR", "Supplier: Alder Works", "Original invoice: AB-7"],
      { columns: COLUMNS, rows: [["Tile returned", "4", "125.00", "-500.00"], [null, "Value of supply", null, "-500.00"]] }, ["GST 18%: -90.00", "Credit amount: -590.00"]));
    expect(result.invoice!.items.map(({ description }) => description)).toEqual(["Tile returned"]);
    expect(result.invoice!.totals.find(({ kind }) => kind === "net")?.value).toBe("-500.00");
  });
});

describe("checking figures", () => {
  it("reports a printed total that is wrong, and leaves it as printed", () => {
    const result = read(invoice([["Rod", "2", "50.00", "100.00"], ["Bar", "1", "30.00", "30.00"]], ["Subtotal: 130.00", "GST 10%: 13.00", "Invoice total: 150.00"]));
    expect(result.invoice!.total.value).toBe("150.00");
    expect(result.warnings).toMatchObject([{ code: "total_mismatch", severity: "review", reported: "150.00", calculated: "143.00", difference: "7.00" }]);
  });

  it("never takes a page's own subtotal for the document's", () => {
    const first = storedPage(1, ["TAX INVOICE", "Invoice No: AB-1", "Invoice Date: 2026-01-31", "Currency: INR", "Supplier: Alder Works"], { columns: COLUMNS, rows: [["Rod", "2", "50.00", "100.00"]] }, ["Page subtotal: 100.00"]);
    const second = storedPage(2, { columns: COLUMNS, rows: [["Bar", "1", "30.00", "30.00"]] }, ["Page subtotal: 35.00", "Subtotal: 130.00", "Invoice total: 130.00"]);
    const result = read(first, second);
    expect(result.invoice!.items).toHaveLength(2); // the repeated heading is not a row
    expect(result.warnings).toMatchObject([{ code: "page_subtotal_mismatch", reported: "35.00", calculated: "30.00" }]);
  });

  it("keeps the signs of a credit note and the invoice it corrects", () => {
    const result = read(storedPage(1, ["CREDIT NOTE", "Credit note no: CN-9", "Date: 2026-02-03", "Currency: INR", "Supplier: Alder Works", "Original invoice: AB-1"],
      { columns: COLUMNS, rows: [["Rod returned", "-2", "50.00", "-100.00"], ["Rate fix", "1", "-5.00", "(5.00)"]] }, ["Subtotal: -105.00", "GST 10%: -10.50", "Total: -115.50"]));
    expect(result).toMatchObject({ type: "credit_note", invoice: { originalInvoice: { value: "AB-1" }, total: { value: "-115.50" } } });
    expect(result.invoice!.items.map(({ amount }) => amount)).toEqual(["-100.00", "-5.00"]);
    expect(result.warnings).toEqual([]);
  });

  it("tells a missing amount from a stated zero", () => {
    const result = read(invoice([["Free sample", "4", "0.00", "0.00"], ["Bar", "3", "30.00", null]], ["Invoice total: 90.00"]));
    expect(result.invoice!.items.map(({ amount, review }) => [amount, review])).toEqual([["0.00", false], [null, true]]);
    expect(result.warnings.map(({ code }) => code)).toEqual(["missing_amount", "total_unchecked"]);
  });

  it("says which fields are missing instead of filling them in", () => {
    const result = read(storedPage(1, ["INVOICE"], { columns: COLUMNS, rows: [["Rod", "1", "5.00", "5.00"]] }));
    expect(result.invoice).toMatchObject({ number: { value: null }, date: { value: null }, currency: { value: null }, total: { value: null } });
    expect(result.warnings.filter(({ code }) => code === "missing_field").map(({ message }) => message)).toEqual(["No seller was found.", "No invoice number was found.", "No date was found.", "No currency was found.", "No total was found."]);
  });

  it("leaves two different values for one field to a person", () => {
    const page = invoice([["Rod", "1", "5.00", "5.00"]], ["Invoice total: 5.00"], ["Document no: ZZ-7"]);
    expect(read(page).invoice!.number.review).toBe(true);
    expect(codes([page])).toContain("ambiguous_field");
  });

  it.each([["1,23,456.70", "123456.70"], ["(45.00)", "-45.00"], ["45.00-", "-45.00"], ["₹ 12.5", "12.5"], ["0.00", "0.00"], ["", null], ["n/a", null], ["12-03", null]])("reads %j as %s", (printed, value) => {
    expect(readNumber(printed)).toBe(value);
  });
});

describe("registers and registrations", () => {
  it("keeps every tax row, including repeats of one document number", () => {
    const columns = ["Period", "Counterparty", "GSTIN", "Invoice", "Rate", "Taxable", "Tax", "Gross"];
    const row = (rate: string, taxable: string, tax: string, gross: string) => ["2026-01", "Birch Stores", "07DEMOX0001A1ZX", "AB-1", rate, taxable, tax, gross];
    const result = read(storedPage(1, ["GST PURCHASE REGISTER"], { columns, rows: [row("5%", "100.00", "5.00", "105.00"), row("5%", "100.00", "5.00", "105.00"), row("18%", "100.00", "18.00", "119.00")] }));
    expect(result.register!.rows).toHaveLength(3);
    expect(result.warnings).toMatchObject([{ code: "row_mismatch", reported: "119.00", calculated: "118.00" }]);
    expect(buildFacts(result).map(({ kind, role, name, value }) => [kind, role, name, value])).toEqual([["party", "counterparty", null, "Birch Stores"], ["identifier", "counterparty", "Birch Stores", "07DEMOX0001A1ZX"]]);
  });

  it("keeps the registrant apart from anyone else named on the page", () => {
    const result = read(storedPage(1, ["GST REGISTRATION CERTIFICATE", "Legal name: Arden Mills", "Trade name: Arden", "GSTIN: 05DEMOX0105A1ZX"], { note: "Copy for Birch Stores" }));
    expect(result).toMatchObject({ type: "gst_registration", registration: { legalName: { value: "Arden Mills" }, gstin: { value: "05DEMOX0105A1ZX" } }, parties: [{ role: "registrant" }], annotations: [{ text: "Copy for Birch Stores" }] });
  });

  it("does not give one party another's GSTIN", () => {
    const result = read(invoice([["Rod", "1", "5.00", "5.00"]], ["Invoice total: 5.00"], ["Manufacturer: Alder Works", "Buyer GSTIN: 07DEMOX0001A1ZX"]));
    expect(result.parties.map(({ role, name, gstin }) => [role, name.value, gstin.value])).toEqual([["seller", "Alder Works", null], ["buyer", "Birch Stores", "07DEMOX0001A1ZX"], ["manufacturer", "Alder Works", null]]);
  });
});

describe("what people added by hand", () => {
  it("is kept, pointed out, and never guessed", () => {
    const result = read(storedPage(1, ["Delivery record"], { note: "hold two pallets" }, { note: null }));
    expect(result.annotations.map(({ text }) => text)).toEqual(["hold two pallets", null]);
    expect(result.warnings.filter(({ severity }) => severity === "review").map(({ code }) => code)).toEqual(["handwriting", "illegible"]);
  });
});

describe("passages", () => {
  const build = (...pages: StoredPage[]) => buildPassages(pages, read(...pages));

  it("carry the clause they belong to across pages, and stay on one page each", () => {
    const passages = build(storedPage(1, { heading: "4. Payment" }, { heading: "4.2 Late payment" }, ["Interest runs from the due date."]), storedPage(2, ["It stops when payment arrives."], { heading: "5. Term" }, ["One year."]));
    expect(passages.map(({ page, kind, section, text }) => [page, kind, section, text])).toEqual([
      [1, "clause", "4. Payment › 4.2 Late payment", "Interest runs from the due date."], [2, "clause", "4. Payment › 4.2 Late payment", "It stops when payment arrives."], [2, "clause", "5. Term", "One year."],
    ]);
    expect(passages.map(({ seq }) => seq)).toEqual([1, 2, 3]);
  });

  it("repeat the column names with every group of rows, and cover each row once", () => {
    const rows = Array.from({ length: 60 }, (_, at) => [`Item ${at} ${"x".repeat(20)}`, "1", "2.00", "2.00"]);
    const found = build(storedPage(1, { columns: COLUMNS, rows })).filter(({ kind }) => kind === "rows");
    expect(found.length).toBeGreaterThan(1);
    for (const { text } of found) expect(text.startsWith("Description | Qty | Unit price | Amount\n")).toBe(true);
    expect(found.flatMap(({ text }) => text.split("\n").slice(1))).toEqual(rows.map((cells) => cells.join(" | ")));
  });

  it("state whose value a fact is", () => {
    const facts = build(invoice([["Rod", "1", "5.00", "5.00"]], ["Invoice total: 5.00"], ["Supplier GSTIN: 05DEMOX0105A1ZX"])).filter(({ kind }) => kind === "fact").map(({ text }) => text).join("\n");
    expect(facts).toMatch(/seller.*Alder Works/i);
    expect(facts).toMatch(/seller's GSTIN .* 05DEMOX0105A1ZX \(Alder Works\)/);
  });

  it("split a very long line rather than fail", () => {
    expect(build(storedPage(1, ["y".repeat(9000)])).map(({ text }) => text.length)).toEqual([4000, 4000, 1000]);
  });
});

it("shows pages saved by the first version, marked as outdated", () => {
  const old = upgradeContent({ version: 1, lines: [{ text: "Total 5", box: [0, 0, 1, 1] }] });
  expect(old).toMatchObject({ outdated: true, content: { version: 2, lines: [{ text: "Total 5" }], tables: [], blocks: [{ from: 1, to: 1 }] } });
  expect(upgradeContent(storedPage(1, ["x"]).content).outdated).toBe(false);
});
