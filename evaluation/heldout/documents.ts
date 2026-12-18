// Held-out synthetic documents, written on 18 December 2026 before any change to the spatial reading rules, and never
// used to tune them. Every company, identifier and amount is invented. Layouts are different from the unfamiliar set:
// label and value columns at other distances, values right-aligned at the page edge, and two party panels side by
// side, where a label must not take the value of the panel beside it.
import { makePdf, widthOf, type Placed } from "../../tests/pdf";

const left = (x: number, y: number, text: string, size = 10): Placed => ({ x, y, text, size });
const right = (x: number, y: number, text: string, size = 10): Placed => ({ x: x - widthOf(text, size), y, text, size });

export const H1 = { gstin: "33AAKCT5821M1ZQ", legal: "Tidewell Marine Fittings Private Limited", trade: "Tidewell Marine", status: "Active", constitution: "Private Limited Company" };
function h1() {
  return makePdf([{ text: [
    left(60, 64, "GST Registration Certificate", 17), left(60, 84, "Synthetic document for testing. Not issued by any authority.", 8),
    left(60, 130, "GSTIN"), left(330, 130, H1.gstin),
    left(60, 152, "Legal name of business"), left(330, 152, H1.legal),
    left(60, 174, "Trade name, if any"), left(330, 174, H1.trade),
    left(60, 196, "Constitution of business"), left(330, 196, H1.constitution),
    left(60, 218, "Period of validity"), left(330, 218, "From 12/02/2021"),
    left(60, 240, "Registration status"), left(330, 240, H1.status),
    left(60, 300, "This certificate is shown for testing the reading of label and value columns."),
  ] }]);
}

export const H2 = { gstin: "07AAHFB9031C1Z5", legal: "Bramblewick Studio LLP", status: "Active" };
function h2() {
  return makePdf([{ text: [
    left(60, 64, "Certificate of GST Registration", 16), left(60, 82, "Synthetic document for testing.", 8),
    left(60, 140, "Legal Name"), right(550, 140, H2.legal),
    left(60, 162, "GSTIN"), right(550, 162, H2.gstin),
    left(60, 184, "Constitution of Business"), right(550, 184, "Limited Liability Partnership"),
    left(60, 206, "Status"), right(550, 206, H2.status),
  ] }]);
}

export const H3 = { number: "TW/INV/0457", date: "2026-11-14", seller: "Tidewell Marine Fittings Private Limited", sellerGstin: H1.gstin,
  buyer: "Corran Bay Boatworks", buyerGstin: "32AAECC6610B1ZW", rows: [["Brass deck cleat 150 mm", "40", "385.00"], ["Stainless shackle 8 mm", "120", "92.50"]] as const };
const h3Net = H3.rows.reduce((sum, [, quantity, price]) => sum + Number(quantity) * Number(price), 0);
export const H3_TOTALS = { net: h3Net.toFixed(2), tax: (h3Net * 0.18).toFixed(2), total: (h3Net * 1.18).toFixed(2) };
function h3() {
  const money = (value: number) => value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text: Placed[] = [
    left(60, 60, H3.seller, 13), left(60, 78, "Plot 7, Harbour Industrial Area, Thoothukudi"), left(60, 94, `GSTIN: ${H3.sellerGstin}`),
    left(60, 130, "TAX INVOICE", 15),
    left(330, 130, "Invoice No."), right(550, 130, H3.number),
    left(330, 148, "Invoice Date"), right(550, 148, "14-11-2026"),
    left(330, 166, "Place of supply"), right(550, 166, "Kerala"),
    left(60, 200, "Bill to:"), left(60, 216, H3.buyer), left(60, 232, `GSTIN: ${H3.buyerGstin}`),
    left(60, 280, "Description"), right(380, 280, "Qty"), right(460, 280, "Rate"), right(550, 280, "Amount"),
  ];
  H3.rows.forEach(([what, quantity, price], index) => {
    const y = 300 + index * 18;
    text.push(left(60, y, what), right(380, y, quantity), right(460, y, price), right(550, y, money(Number(quantity) * Number(price))));
  });
  text.push(left(330, 360, "Taxable value"), right(550, 360, money(h3Net)), left(330, 378, "IGST @ 18%"), right(550, 378, money(h3Net * 0.18)),
    left(330, 396, "Invoice total"), right(550, 396, money(h3Net * 1.18)));
  return makePdf([{ text, rules: [[60, 288, 550, 288], [60, 340, 550, 340]] }]);
}

export const H4 = { number: "NRP-2210", date: "2026-10-03", seller: "Nettlefield Rope Works", sellerGstin: "24AAFCN2288Q1ZD",
  buyer: "Saltmarsh Chandlery", buyerGstin: "27AAKFS7154H1Z2", amount: "12500.00" };
function h4() {
  return makePdf([{ text: [
    left(60, 60, "Tax Invoice", 16),
    left(60, 90, "Invoice No."), right(550, 90, H4.number),
    left(60, 108, "Date"), right(550, 108, "03 Oct 2026"),
    left(60, 150, "Supplier", 11), left(320, 150, "Recipient", 11),
    left(60, 170, "Name"), left(140, 170, H4.seller), left(320, 170, "Name"), left(400, 170, H4.buyer),
    left(60, 188, "GSTIN"), left(140, 188, H4.sellerGstin), left(320, 188, "GSTIN"), left(400, 188, H4.buyerGstin),
    left(60, 206, "State"), left(140, 206, "Gujarat"), left(320, 206, "State"), left(400, 206, "Maharashtra"),
    left(60, 250, "Description"), right(550, 250, "Amount"),
    left(60, 270, "Polyester mooring line, 24 mm, 200 m"), right(550, 270, "12,500.00"),
    left(330, 310, "Taxable value"), right(550, 310, "12,500.00"), left(330, 328, "IGST @ 12%"), right(550, 328, "1,500.00"),
    left(330, 346, "Total"), right(550, 346, "14,000.00"),
  ], rules: [[60, 258, 550, 258]] }]);
}

export function heldoutFixtures(): Record<string, Buffer> {
  return { "h1-registration-certificate.pdf": h1(), "h2-registration-right-aligned.pdf": h2(), "h3-invoice-header-columns.pdf": h3(), "h4-invoice-party-panels.pdf": h4() };
}
