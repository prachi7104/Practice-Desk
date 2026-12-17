// What a careful person reads on each synthetic document. Values are the printed ones from documents.ts, written as
// they appear on the page (dates as ISO). They are never taken from what the application extracts.
import type { Expected } from "../expected";
import {
  AGREEMENT, CERAMICS, CREDIT, PUMPS, STATIONERY, ceramicsAmount, ceramicsNet, ceramicsTax, ceramicsTotal, creditNet, creditTax,
  creditTotal, money, pumpsNet, pumpsTax, registerRows, stationeryNet, stationeryTax,
} from "./documents";

const plain = (value: number) => value.toFixed(2);
const agreementLine = (start: string) => AGREEMENT.find(([, , text]) => text.startsWith(start))!;

export const UNFAMILIAR: Record<string, Expected & { what: string }> = {
  "u1-ceramics-invoice.pdf": {
    what: "Digital invoice: serif type, quantity first, decimal quantities, unusual labels, separate delivery address",
    folder: "unfamiliar", outcome: "ready", type: "invoice",
    fields: {
      "invoice.number": CERAMICS.number, "invoice.date": CERAMICS.date, "invoice.currency": "INR",
      "seller.name": CERAMICS.seller, "seller.gstin": CERAMICS.sellerGstin, "buyer.name": CERAMICS.buyer, "buyer.gstin": CERAMICS.buyerGstin,
      "consignee.name": CERAMICS.deliverTo, "total.net": plain(ceramicsNet), "total.tax": plain(ceramicsTax), "invoice.total": plain(ceramicsTotal),
    },
    rows: { count: CERAMICS.rows.length, sumOf: "amount", sum: plain(ceramicsNet) },
    cells: {
      in: "items", columns: ["description", "quantity unit", "hsn", "unitPrice", "amount"],
      rows: CERAMICS.rows.map((row) => [row[2], `${row[0]} ${row[1]}`, row[3], money(row[4]), money(ceramicsAmount(row))]),
      pages: CERAMICS.rows.map(() => 1),
    },
    text: [[1, "Goods once delivered are accepted subject to inspection within 7 days."]],
    warnings: [],
  },
  "u2-scanned-invoice.jpg": {
    what: "Scanned invoice: turned 2.2 degrees, blurred and speckled, no buyer GSTIN, a pen note, an unreadable scribble, total 200.00 too high",
    folder: "unfamiliar", outcome: "ready", type: "invoice",
    fields: {
      "invoice.number": STATIONERY.number, "invoice.date": STATIONERY.date, "seller.name": STATIONERY.seller, "seller.gstin": STATIONERY.sellerGstin,
      "buyer.name": STATIONERY.buyer, "buyer.gstin": null,
      "total.net": plain(stationeryNet), "total.tax": plain(stationeryTax), "invoice.total": plain(STATIONERY.printedTotal),
    },
    rows: { count: STATIONERY.rows.length, sumOf: "amount", sum: plain(stationeryNet) },
    cells: {
      in: "items", columns: ["description", "quantity", "unitPrice", "amount"],
      rows: STATIONERY.rows.map(([item, quantity, price]) => [item, String(quantity), money(price), money(quantity * price)]),
      pages: STATIONERY.rows.map(() => 1),
    },
    hand: [STATIONERY.note, null],
    warnings: [{ code: "total_mismatch", difference: plain(STATIONERY.printedTotal - stationeryNet - stationeryTax) }, { code: "handwriting" }, { code: "illegible" }],
    visionPages: 1, rotation: 0,
  },
  "u3-purchase-register.pdf": {
    what: "Three-page register: repeated header, IGST beside CGST and SGST, blank tax cells, rows continuing across pages",
    folder: "unfamiliar", outcome: "ready", type: "gst_register",
    rows: { count: registerRows().length },
    allRows: registerRows().map(({ page, cells }) => [page, ...cells] as [number, ...string[]]),
    text: [[1, "Inward Supplies Register"], [3, "Page 3 of 3"]],
    warnings: [],
  },
  "u4-services-agreement.pdf": {
    what: "Three-page agreement: a general damage rule, a later specific rule with stated precedence, negated provisions, unrelated deadlines",
    folder: "unfamiliar", outcome: "ready", type: "agreement",
    text: (["3.2", "4.1", "4.2", "4.3", "9.1", "9.2"] as const).map((id) => { const [page, , line] = agreementLine(id); return [page, line] as [number, string]; }),
    warnings: [],
  },
  "u5-credit-note.pdf": {
    what: "Credit note against u1's invoice, with negative amounts",
    folder: "unfamiliar", outcome: "ready", type: "credit_note",
    fields: {
      "invoice.number": CREDIT.number, "invoice.originalInvoice": CREDIT.against, "invoice.date": CREDIT.date,
      "seller.name": CERAMICS.seller, "buyer.name": CERAMICS.buyer,
      "total.net": plain(creditNet), "total.tax": plain(creditTax), "invoice.total": plain(creditTotal),
    },
    rows: { count: 1, sumOf: "amount", sum: plain(creditNet) },
    warnings: [],
  },
  "u6a-distributor-invoice.pdf": {
    what: "Distributor invoice naming a different manufacturer; seller, buyer and manufacturer are three companies",
    folder: "unfamiliar", outcome: "ready", type: "invoice",
    fields: {
      "invoice.number": PUMPS.number, "invoice.date": PUMPS.date, "seller.name": PUMPS.seller, "seller.gstin": PUMPS.sellerGstin,
      "buyer.name": PUMPS.buyer, "buyer.gstin": PUMPS.buyerGstin, "manufacturer.name": PUMPS.manufacturer,
      "total.net": plain(pumpsNet), "invoice.total": plain(pumpsNet + pumpsTax),
    },
    rows: { count: PUMPS.rows.length, sumOf: "amount", sum: plain(pumpsNet) },
    warnings: [],
  },
  "u6b-manufacturer-registration.pdf": {
    what: "Registration certificate holding the manufacturer's GSTIN, which the invoice does not print",
    folder: "unfamiliar", outcome: "ready", type: "gst_registration",
    fields: { "registration.legalName": PUMPS.manufacturer, "registration.tradeName": "Halcyon Pumps", "registration.gstin": PUMPS.manufacturerGstin, "registration.status": "Active" },
    warnings: [],
  },
};
