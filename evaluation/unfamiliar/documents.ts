// Original synthetic documents for testing on layouts the application was not built around. Every company, person,
// identifier and amount is invented. Nothing is copied from the assignment's fixture pack.
//
// The printed values live in the data below, and `expected.ts` is written from these same printed values, never from
// what the application reads. Digital PDFs are rebuilt byte for byte on every run. The scan is a rendered,
// rotated and degraded picture of a PDF built here; it is saved in fixtures/ because rasterising is not identical
// on every machine.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { openPdf } from "@/lib/processing/pdf";
import { makePdf, widthOf, type Placed } from "../../tests/pdf";

type Font = Placed["font"];
const left = (x: number, y: number, text: string, size = 10, font: Font = "sans"): Placed => ({ x, y, text, size, font });
const right = (x: number, y: number, text: string, size = 10, font: Font = "sans"): Placed => ({ x: x - widthOf(text, size), y, text, size, font });
export const money = (value: number) => value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round = (value: number) => Math.round(value * 100) / 100;

// 1. A digital invoice: serif type, quantity first, decimal quantities, and labels unlike the samples
//    ("Bill No.", "Dated", "Value of supply", "Amount payable"). Seller, buyer and delivery address all differ.
export const CERAMICS = {
  seller: "Larkspur Ceramics Private Limited", sellerGstin: "29AAKCL4821Q1Z7",
  buyer: "Tamarind Hotels LLP", buyerGstin: "32AAJFT7716M1ZQ", deliverTo: "Tamarind Hotels Kochi Kitchen Store",
  number: "LCR-2231", printedDate: "09-Nov-2026", date: "2026-11-09",
  rows: [
    ["2.5", "kg", "Glaze powder, celadon", "3207", 1840.0],
    ["12.75", "m", "Kiln shelf edging strip", "6903", 96.0],
    ["40", "pcs", "Stoneware serving bowl 18 cm", "6912", 385.5],
    ["0.5", "kg", "Gold lustre overglaze", "3207", 9600.0],
    ["6", "pcs", "Teak display stand", "4419", 1125.0],
  ] as [string, string, string, string, number][],
};
export const ceramicsAmount = (row: (typeof CERAMICS.rows)[number]) => round(Number(row[0]) * row[4]);
export const ceramicsNet = round(CERAMICS.rows.reduce((sum, row) => sum + ceramicsAmount(row), 0));
export const ceramicsTax = round(ceramicsNet * 0.18);
export const ceramicsTotal = round(ceramicsNet + ceramicsTax);

function ceramicsInvoice() {
  const serif = (x: number, y: number, text: string, size = 10) => left(x, y, text, size, "serif");
  const serifRight = (x: number, y: number, text: string, size = 10) => right(x, y, text, size, "serif");
  const columns = [60, 110, 150, 360, 470, 550];
  const text: Placed[] = [
    serif(60, 56, CERAMICS.seller, 16), serif(60, 74, "Plot 7, Kiln Road, Mysuru 570016"), serif(60, 88, `GSTIN: ${CERAMICS.sellerGstin}`),
    serifRight(550, 56, "TAX INVOICE", 14),
    serif(380, 112, "Bill No."), serifRight(550, 112, CERAMICS.number), serif(380, 126, "Dated"), serifRight(550, 126, CERAMICS.printedDate),
    serif(60, 140, "Invoiced to:"), serif(60, 154, CERAMICS.buyer), serif(60, 168, `GSTIN: ${CERAMICS.buyerGstin}`), serif(60, 182, "MG Road, Ernakulam 682011"),
    serif(320, 154, "Deliver to:"), serif(320, 168, CERAMICS.deliverTo), serif(320, 182, "Willingdon Island, Kochi 682003"),
    serif(columns[0]!, 230, "Qty"), serif(columns[1]!, 230, "Unit"), serif(columns[2]!, 230, "Item description"), serif(columns[3]!, 230, "HSN"),
    serifRight(columns[4]!, 230, "Rate (INR)"), serifRight(columns[5]!, 230, "Line total (INR)"),
  ];
  CERAMICS.rows.forEach((row, index) => {
    const y = 252 + index * 18;
    text.push(serif(columns[0]!, y, row[0]), serif(columns[1]!, y, row[1]), serif(columns[2]!, y, row[2]), serif(columns[3]!, y, row[3]),
      serifRight(columns[4]!, y, money(row[4])), serifRight(columns[5]!, y, money(ceramicsAmount(row))));
  });
  const end = 252 + CERAMICS.rows.length * 18 + 12;
  text.push(
    serif(380, end + 10, "Value of supply"), serifRight(550, end + 10, money(ceramicsNet)),
    serif(380, end + 26, "IGST @ 18%"), serifRight(550, end + 26, money(ceramicsTax)),
    serif(380, end + 46, "Amount payable", 12), serifRight(550, end + 46, money(ceramicsTotal), 12),
    serif(60, end + 90, "Goods once delivered are accepted subject to inspection within 7 days."),
  );
  return makePdf([{ text, rules: [[60, 236, 550, 236], [60, end, 550, end]] }]);
}

// 2. A scanned invoice. Rendered from a PDF, turned a little, speckled and blurred. The buyer has no GSTIN and
//    there is no due date. The printed total is 200.00 more than the rows and tax add up to.
export const STATIONERY = {
  seller: "Pebblecrest Office Supplies", sellerGstin: "27AAHCP3390K1Z2", buyer: "Marlow & Dunn Architects",
  number: "PCS-7714", printedDate: "21/10/2026", date: "2026-10-21",
  rows: [
    ["A4 copier paper 75 gsm (ream)", 30, 265.0],
    ["Archival box files", 24, 180.0],
    ["Drafting film roll 914 mm", 3, 1450.0],
    ["Technical pen set", 2, 915.0],
  ] as [string, number, number][],
  printedTotal: 21971.0,
  note: "Check rate with Ravi",
};
export const stationeryNet = round(STATIONERY.rows.reduce((sum, [, quantity, price]) => sum + quantity * price, 0));
export const stationeryTax = round(stationeryNet * 0.18);

function stationeryPdf() {
  const text: Placed[] = [
    left(60, 60, STATIONERY.seller, 18), left(60, 78, "22 Dockyard Lane, Pune 411001"), left(60, 92, `GSTIN ${STATIONERY.sellerGstin}`),
    right(550, 60, "INVOICE", 16),
    left(380, 120, "Invoice #"), right(550, 120, STATIONERY.number), left(380, 134, "Date"), right(550, 134, STATIONERY.printedDate),
    left(60, 130, "Sold to"), left(60, 144, STATIONERY.buyer), left(60, 158, "4th Floor, Indigo Court, Pune"),
    left(60, 220, "Item"), right(390, 220, "Qty"), right(470, 220, "Price"), right(550, 220, "Amount"),
  ];
  STATIONERY.rows.forEach(([item, quantity, price], index) => {
    const y = 242 + index * 18;
    text.push(left(60, y, item), right(390, y, String(quantity)), right(470, y, money(price)), right(550, y, money(quantity * price)));
  });
  const end = 242 + STATIONERY.rows.length * 18 + 10;
  text.push(
    left(380, end + 10, "Subtotal"), right(550, end + 10, money(stationeryNet)),
    left(380, end + 26, "GST 18%"), right(550, end + 26, money(stationeryTax)),
    left(380, end + 46, "Total", 12), right(550, end + 46, money(STATIONERY.printedTotal), 12),
  );
  return makePdf([{ text, rules: [[60, 226, 550, 226], [60, end, 550, end]] }]);
}

/** A seeded generator, so the speckles are the same on every run. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export async function stationeryScan(): Promise<Buffer> {
  const document = await openPdf(new Uint8Array(stationeryPdf()), 1);
  const flat = await loadImage(await (await document.draw(1, 1700)).encode("png"));
  await document.close();
  const canvas = createCanvas(flat.width + 120, flat.height + 120);
  const context = canvas.getContext("2d");
  context.fillStyle = "#f1efe8";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((2.2 * Math.PI) / 180);
  context.filter = "blur(0.8px)";
  context.drawImage(flat, -flat.width / 2, -flat.height / 2);
  context.restore();
  // A note in pen, and a scribble beside the total that cannot be read.
  context.save();
  context.fillStyle = "#1f3a8a";
  context.font = "italic 34px 'Comic Sans MS', 'Segoe Print', cursive";
  context.translate(170, canvas.height * 0.72);
  context.rotate((-6 * Math.PI) / 180);
  context.fillText(STATIONERY.note, 0, 0);
  context.restore();
  const next = random(7714);
  context.strokeStyle = "#1f3a8a";
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(250, canvas.height * 0.62);
  for (let step = 0; step < 14; step += 1) context.lineTo(250 + step * 13, canvas.height * 0.62 + (next() - 0.5) * 36);
  context.stroke();
  // Speckles and a faint grey cast, like a tired scanner.
  for (let speck = 0; speck < 2600; speck += 1) {
    context.fillStyle = next() < 0.5 ? "rgba(60,60,60,0.55)" : "rgba(255,255,255,0.8)";
    context.fillRect(next() * canvas.width, next() * canvas.height, 1 + next() * 2, 1 + next() * 2);
  }
  context.fillStyle = "rgba(120,110,90,0.06)";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.encode("jpeg", 72);
}

// 3. A three-page purchase register: the header repeats on each page, IGST and CGST/SGST sit side by side and are
//    blank where they do not apply, and the rows continue across pages.
const SUPPLIERS: [string, string][] = [
  ["Quillon Dairy Cooperative", "29AABAQ1123R1Z4"], ["Monsoon Spice Traders", "32AAGFM4402D1Z8"], ["Granite Hill Bakeries", "29AAECG7730N1Z1"],
  ["Copperleaf Kitchenware", "27AAHCC2219J1ZP"], ["Rivermouth Fisheries", "32AARFR6610B1Z6"], ["Sundial Gas Agency", "29AAPFS5581E1ZD"],
  ["Ashgrove Linen Services", "33AAKFA9043M1ZW"], ["Kestrel Cleaning Supplies", "29AAHCK3307G1Z2"],
];
const RATES = [5, 12, 18];
export type RegisterRow = { page: number; cells: string[] };
export const REGISTER_COLUMNS = ["Sl.", "Supplier name", "Supplier GSTIN", "Bill no.", "Bill date", "Taxable value", "IGST", "CGST", "SGST", "Bill total"];
export const REGISTER_PAGES = [12, 12, 10];

export function registerRows(): RegisterRow[] {
  const next = random(2027);
  const rows: RegisterRow[] = [];
  let serial = 0;
  REGISTER_PAGES.forEach((count, at) => {
    for (let index = 0; index < count; index += 1) {
      serial += 1;
      const [name, gstin] = SUPPLIERS[Math.floor(next() * SUPPLIERS.length)]!;
      const rate = RATES[Math.floor(next() * RATES.length)]!;
      const taxable = round(Math.floor(next() * 9000 + 600) + Math.floor(next() * 4) * 0.25);
      const interState = !gstin.startsWith("29");
      const tax = round(taxable * rate / 100);
      const half = round(tax / 2);
      const total = round(taxable + (interState ? tax : half * 2));
      const day = 1 + Math.floor(next() * 28), month = 10 + Math.floor((serial - 1) / 12);
      rows.push({ page: at + 1, cells: [String(serial), name, gstin, `B/${String(4100 + serial * 7)}`,
        `${String(day).padStart(2, "0")}-${String(month).padStart(2, "0")}-2026`,
        money(taxable), interState ? money(tax) : "", interState ? "" : money(half), interState ? "" : money(half), money(total)] });
    }
  });
  return rows;
}

function registerPdf() {
  const xs = [40, 62, 200, 300, 352, 455, 500, 545, 590, 650];
  const rightAligned = new Set([5, 6, 7, 8, 9]);
  const rows = registerRows();
  return makePdf(REGISTER_PAGES.map((_, at) => {
    const text: Placed[] = [left(40, 40, "Inward Supplies Register - October to December 2026", 13),
      left(40, 56, "Saffron Leaf Restaurants Private Limited, Bengaluru", 9), right(650, 40, `Page ${at + 1} of ${REGISTER_PAGES.length}`, 9)];
    REGISTER_COLUMNS.forEach((name, column) => text.push(rightAligned.has(column) ? right(xs[column]!, 84, name, 8) : left(xs[column]!, 84, name, 8)));
    rows.filter(({ page }) => page === at + 1).forEach(({ cells }, index) => {
      const y = 104 + index * 16;
      cells.forEach((cell, column) => { if (cell) text.push(rightAligned.has(column) ? right(xs[column]!, y, cell, 7.5) : left(xs[column]!, y, cell, 7.5)); });
    });
    return { size: [690, 400] as [number, number], text, rules: [[40, 90, 650, 90]] };
  }));
}

// 4. A three-page services agreement: a general damage rule on page 2, a narrower rule for frozen seafood on page 3
//    with a stated precedence, negated provisions, and an invoice-dispute period that is not a damage deadline.
export const AGREEMENT: [page: number, section: string | null, text: string][] = [
  [1, null, "Cold Storage and Distribution Services Agreement"],
  [1, null, "Between Northern Lights Cold Stores Private Limited (the Provider) and Saffron Leaf Restaurants Private Limited (the Customer)."],
  [1, "1. Definitions", "1.1 Business Day means a day other than a Sunday or a public holiday in Bengaluru."],
  [1, "2. Services", "2.1 The Provider will store and deliver chilled and frozen goods for the Customer."],
  [1, "3. Invoices and disputes", "3.1 Invoices are payable within 30 days of the invoice date."],
  [1, null, "3.2 The Customer must raise any dispute about an invoice within 15 days of the invoice date."],
  [2, "4. Delivery and damage", "4.1 Damage to delivered goods must be reported within 5 Business Days after delivery."],
  [2, null, "4.2 The Customer is not required to give notice of delivery delays shorter than two hours."],
  [2, null, "4.3 The Provider does not accept liability for goods packed by the Customer."],
  [2, "5. Termination", "5.1 Either party may end this Agreement by giving 60 days written notice."],
  [3, "9. Special provisions", "9.1 Damage to frozen seafood must be reported within 24 hours after delivery."],
  [3, null, "9.2 Clause 9.1 prevails over clause 4.1 for frozen seafood."],
  [3, "10. Signatures", "Signed for the Provider and for the Customer on 2 November 2026."],
];

function agreementPdf() {
  return makePdf([1, 2, 3].map((page) => {
    const text: Placed[] = [];
    let y = 70;
    for (const [at, section, line] of AGREEMENT) {
      if (at !== page) continue;
      if (section) { y += 10; text.push(left(72, y, section, 13)); y += 22; }
      const title = line === AGREEMENT[0]![2];
      // Long sentences are split across lines, as a word processor would.
      const words = line.split(" ");
      let current = "";
      for (const word of words) {
        if (widthOf(`${current} ${word}`, title ? 16 : 10) > 460 && current) { text.push(left(72, y, current, title ? 16 : 10)); y += title ? 20 : 14; current = word; }
        else current = current ? `${current} ${word}` : word;
      }
      text.push(left(72, y, current, title ? 16 : 10));
      y += title ? 28 : 20;
    }
    text.push(right(540, 760, `Page ${page} of 3`, 8));
    return { text };
  }));
}

// 5. A credit note against the invoice in 1, with negative amounts.
export const CREDIT = {
  number: "LCR-CN-0917", printedDate: "18-Nov-2026", date: "2026-11-18", against: CERAMICS.number,
  row: ["Stoneware serving bowl 18 cm, returned damaged", "8", 385.5] as [string, string, number],
};
export const creditNet = -round(Number(CREDIT.row[1]) * CREDIT.row[2]);
export const creditTax = -round(-creditNet * 0.18);
export const creditTotal = round(creditNet + creditTax);

function creditNotePdf() {
  const serif = (x: number, y: number, text: string, size = 10) => left(x, y, text, size, "serif");
  const serifRight = (x: number, y: number, text: string, size = 10) => right(x, y, text, size, "serif");
  const [item, quantity, price] = CREDIT.row;
  return makePdf([{ text: [
    serif(60, 56, CERAMICS.seller, 16), serif(60, 74, "Plot 7, Kiln Road, Mysuru 570016"), serif(60, 88, `GSTIN: ${CERAMICS.sellerGstin}`),
    serifRight(550, 56, "CREDIT NOTE", 14),
    serif(360, 112, "Credit Note No."), serifRight(550, 112, CREDIT.number), serif(360, 126, "Dated"), serifRight(550, 126, CREDIT.printedDate),
    serif(360, 140, "Against Bill No."), serifRight(550, 140, CERAMICS.number), serif(360, 154, "Bill dated"), serifRight(550, 154, CERAMICS.printedDate),
    serif(60, 140, "Issued to:"), serif(60, 154, CERAMICS.buyer), serif(60, 168, `GSTIN: ${CERAMICS.buyerGstin}`),
    serif(60, 210, "Reason: return of damaged goods."),
    serif(60, 240, "Description"), serifRight(400, 240, "Qty"), serifRight(470, 240, "Rate"), serifRight(550, 240, "Amount (INR)"),
    serif(60, 262, item), serifRight(400, 262, quantity), serifRight(470, 262, money(price)), serifRight(550, 262, money(creditNet)),
    serif(370, 300, "Value of supply"), serifRight(550, 300, money(creditNet)),
    serif(370, 316, "IGST @ 18%"), serifRight(550, 316, money(creditTax)),
    serif(370, 336, "Credit amount", 12), serifRight(550, 336, money(creditTotal), 12),
  ], rules: [[60, 246, 550, 246], [60, 280, 550, 280]] }]);
}

// 6. Separate identities across two documents: a distributor sells a pump made by another company, and that
//    manufacturer's GSTIN is printed only on its own registration certificate.
export const PUMPS = {
  seller: "Brightwater Industrial Distributors", sellerGstin: "29AACFB5512H1Z9", buyer: "Orchard Lane Foods Private Limited", buyerGstin: "29AABCO7781P1ZK",
  manufacturer: "Halcyon Pumps Limited", manufacturerGstin: "33AAACH4410L1Z3", number: "BW-5520", printedDate: "03/12/2026", date: "2026-12-03",
  rows: [["Centrifugal pump 2 HP, model HP-220", 2, 18400.0], ["Pump mounting kit", 2, 1250.0]] as [string, number, number][],
};
export const pumpsNet = round(PUMPS.rows.reduce((sum, [, quantity, price]) => sum + quantity * price, 0));
export const pumpsTax = round(pumpsNet * 0.18);

function pumpInvoicePdf() {
  const half = round(pumpsTax / 2);
  const text: Placed[] = [
    left(60, 56, PUMPS.seller, 16), left(60, 72, "Industrial Area Phase 2, Peenya, Bengaluru 560058"), left(60, 86, `GSTIN ${PUMPS.sellerGstin}`),
    right(550, 56, "TAX INVOICE", 14),
    left(380, 110, "Invoice No."), right(550, 110, PUMPS.number), left(380, 124, "Invoice Date"), right(550, 124, PUMPS.printedDate),
    left(60, 124, "Buyer"), left(60, 138, PUMPS.buyer), left(60, 152, `GSTIN ${PUMPS.buyerGstin}`),
    left(60, 200, "Description"), right(390, 200, "Qty"), right(470, 200, "Rate"), right(550, 200, "Amount"),
  ];
  PUMPS.rows.forEach(([item, quantity, price], index) => {
    const y = 222 + index * 18;
    text.push(left(60, y, item), right(390, y, String(quantity)), right(470, y, money(price)), right(550, y, money(quantity * price)));
  });
  text.push(
    left(60, 268, `Manufacturer: ${PUMPS.manufacturer}, Coimbatore. Supplied by us as authorised distributor.`, 9),
    left(380, 300, "Taxable value"), right(550, 300, money(pumpsNet)),
    left(380, 316, "CGST 9%"), right(550, 316, money(half)), left(380, 332, "SGST 9%"), right(550, 332, money(half)),
    left(380, 352, "Invoice total", 12), right(550, 352, money(round(pumpsNet + half * 2)), 12),
  );
  return makePdf([{ text, rules: [[60, 206, 550, 206]] }]);
}

function registrationPdf() {
  const text: Placed[] = [
    left(72, 70, "Certificate of GST Registration", 16), left(72, 90, "Synthetic example made for testing. Not an official document.", 8),
    left(72, 130, "Registration Number (GSTIN)"), left(300, 130, PUMPS.manufacturerGstin),
    left(72, 150, "Legal Name"), left(300, 150, PUMPS.manufacturer),
    left(72, 170, "Trade Name"), left(300, 170, "Halcyon Pumps"),
    left(72, 190, "Constitution of Business"), left(300, 190, "Public Limited Company"),
    left(72, 210, "Address of Principal Place of Business"), left(300, 210, "SIDCO Estate, Kurichi, Coimbatore 641021"),
    left(72, 230, "Date of Liability"), left(300, 230, "01/04/2019"),
    left(72, 250, "Status"), left(300, 250, "Active"),
  ];
  return makePdf([{ text }]);
}

export const SCAN = "u2-scanned-invoice.jpg";
/** The digital fixtures, rebuilt identically on every run. */
export function digitalFixtures(): Record<string, Buffer> {
  return {
    "u1-ceramics-invoice.pdf": ceramicsInvoice(),
    "u3-purchase-register.pdf": registerPdf(),
    "u4-services-agreement.pdf": agreementPdf(),
    "u5-credit-note.pdf": creditNotePdf(),
    "u6a-distributor-invoice.pdf": pumpInvoicePdf(),
    "u6b-manufacturer-registration.pdf": registrationPdf(),
  };
}
