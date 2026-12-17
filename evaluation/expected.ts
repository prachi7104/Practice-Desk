import { REGISTER_ROWS } from "./register-rows";

// What a careful person reads in each supplied fixture. Printed values were read from the documents
// themselves, and every table total below was checked by adding up its rows. These values are used
// here and in tests only. Application code never sees them.

export type Expected = {
  folder: string;
  /** "ready", or the code of a correct refusal. */
  outcome: "ready" | "pdf_damaged";
  type?: string;
  /** Path into the extraction (see `pick` in score.ts) and the value it should hold. */
  fields?: Record<string, string | null>;
  /** How many item or register rows, and the printed amount they must add up to. */
  rows?: { count: number; sumOf?: "amount" | "gross"; sum?: string };
  /** Rows checked cell by cell. `in`: invoice items or a page's table. Numbers are compared without commas. `null` is not
   * checked; "" is printed blank and must be read blank. `pages`: for items, the page each row is printed on. */
  cells?: { in: "items" | { page: number }; columns: string[]; rows: (string | null)[][]; pages?: number[] };
  /** Every register row in order, as [page, ...cells]. Each must match the extraction exactly, on the same page. */
  allRows?: [number, ...string[]][];
  /** Text that must appear in the transcription, as printed: on the given page, or within any one page. */
  text?: (string | [page: number, text: string])[];
  /** Notes added by hand, as written. `null` is a mark that cannot be read. */
  hand?: (string | null)[];
  /** Warnings a person should be shown, with the difference where there is one. */
  warnings?: { code: string; difference?: string }[];
  /** Pages read from pictures by the model. */
  visionPages?: number;
  rotation?: number;
};

const table = (text: string) => text.trim().split("\n").map((line) => line.split("|").map((cell) => cell.trim()));
const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2 });

// The timber invoice. Its first page is also what the PNG and the rotated JPEG show.
const WOOD = ["Kiln-dried pine board", "Structural plywood sheet", "Timber brace tapered", "Hardwood pallet runner"];
const HSN = ["4407", "4412", "4421", "4407"];
const TIMBER: [number, number, number][] = [[10, 353, 3530], [17, 688, 11696], [3, 198, 594], [41, 293, 12013], [30, 365, 10950], [13, 700, 9100], [46, 192, 8832], [9, 287, 2583],
  [49, 359, 17591], [43, 694, 29842], [24, 204, 4896], [7, 299, 2093], [16, 353, 5648], [19, 688, 13072], [5, 198, 990], [22, 293, 6446]];
// Page 2 of the two-page scan, read from the page itself.
const TIMBER_PAGE_2: [number, number, number][] = [[40, 365, 14600], [13, 700, 9100], [37, 192, 7104], [45, 287, 12915], [48, 359, 17232], [29, 694, 20126], [47, 204, 9588], [5, 299, 1495]];
const timberRow = ([quantity, price, amount]: [number, number, number], at: number) => [`CT-${String(at + 1).padStart(3, "0")}`, `${WOOD[at % 4]} / lot ${String(at + 7).padStart(2, "0")}`, HSN[at % 4]!, `${quantity} EA`, money(price), "18%", money(amount)];
const timberRows = TIMBER.map(timberRow);
const timberAllRows = [...TIMBER, ...TIMBER_PAGE_2].map(timberRow);
const timberColumns = ["sku", "description", "hsn", "quantity unit", "unitPrice", "taxRate", "amount"];
const timberText = ["CT-205", "Cedarline Timber Company", "05DEMOX0205T1ZX", "Juniper Transit", "PO-CT-205", "Page subtotal"];
// On the two-page scan all six are printed on page 1. The header repeats on page 2; the page subtotal line does not.
const timberScanText = timberText.map((text): [number, string] => [1, text]);
const onPage = (page: number, count: number) => Array<number>(count).fill(page);
const timberParties = { "seller.name": "Cedarline Timber Company", "seller.gstin": "05DEMOX0205T1ZX", "buyer.name": "Juniper Transit", "invoice.number": "CT-205", "invoice.date": "2026-12-02", "invoice.currency": "INR" };

export const EXPECTED: Record<string, Expected> = {
  "01_steel_tax_invoice.pdf": {
    folder: "01_Juniper_Transit", outcome: "ready", type: "invoice",
    fields: { "invoice.number": "NST-441", "invoice.date": "2026-12-02", "invoice.currency": "INR", "seller.name": "Northforge Steelworks", "seller.gstin": "05DEMOX0441J1ZX", "buyer.name": "Juniper Transit",
      "consignee.name": "Juniper Transit Receiving", "total.net": "95260.00", "total.tax": "17146.80", "invoice.total": "112406.80" },
    rows: { count: 30, sumOf: "amount", sum: "95260.00" },
    cells: { in: "items", columns: ["sku", "description", "quantity", "unitPrice", "amount"], rows: [["NST-001", "Mild-steel flats 40 x 5 mm / lot 07", "45", "94.00", "4230.00"], [null, "Cold-rolled steel shim / lot 36", "36", null, "2952.00"]], pages: [1, 2] },
    warnings: [],
  },
  "02_timber_handwritten_scan.pdf": {
    folder: "01_Juniper_Transit", outcome: "ready", type: "invoice", visionPages: 2,
    fields: { ...timberParties, "total.net": "232036.00", "total.tax": "41766.48", "invoice.total": "273877.48" },
    rows: { count: 24, sumOf: "amount", sum: "232036.00" },
    cells: { in: "items", columns: timberColumns, rows: timberAllRows, pages: [...onPage(1, TIMBER.length), ...onPage(2, TIMBER_PAGE_2.length)] },
    text: timberScanText, hand: ["Recheck freight - hold for review"],
    warnings: [{ code: "total_mismatch", difference: "75.00" }, { code: "handwriting" }],
  },
  "03_safety_footwear_invoice.pdf": {
    folder: "01_Juniper_Transit", outcome: "ready", type: "invoice",
    fields: { "invoice.number": "DS-119", "seller.name": "Dockstep Industrial Footwear", "seller.gstin": "05DEMOX0119D1ZX", "manufacturer.name": "Lockstep Footwear Works", "buyer.name": "Juniper Transit",
      "total.net": "366589.00", "total.tax": "65986.02", "invoice.total": "432575.02" },
    rows: { count: 14, sumOf: "amount", sum: "366589.00" },
    cells: { in: "items", columns: ["sku", "description", "quantity", "unitPrice", "amount"], rows: [["DS-001", "Steel-toe work boots UK 7 / lot 07", "18", "980.00", "17640.00"]], pages: [1] },
    warnings: [],
  },
  "01_steel_distributor_invoice.pdf": {
    folder: "02_Meridian_Venue_Works", outcome: "ready", type: "invoice",
    fields: { "invoice.number": "RM-071", "seller.name": "Rivetlane Metals Distribution", "seller.gstin": "05DEMOX0071R1ZX", "manufacturer.name": "Arcbeam Rolling Works", "buyer.name": "Meridian Venue Works",
      "total.net": "86685.00", "total.tax": "15603.30", "invoice.total": "102288.30" },
    rows: { count: 27, sumOf: "amount", sum: "86685.00" },
    cells: { in: "items", columns: ["sku", "description", "quantity", "unitPrice", "amount"], rows: [["RM-001", "Mild-steel flats 40 x 5 mm / lot 07", "3", "94.00", "282.00"]], pages: [1] },
    warnings: [],
  },
  "02_credit_note_with_original_reference.pdf": {
    folder: "02_Meridian_Venue_Works", outcome: "ready", type: "credit_note",
    fields: { "invoice.number": "CN-RM-071", "invoice.originalInvoice": "RM-071", "seller.name": "Rivetlane Metals Distribution", "buyer.name": "Meridian Venue Works",
      "total.net": "-1782.00", "total.tax": "-320.76", "invoice.total": "-2102.76" },
    rows: { count: 12, sumOf: "amount", sum: "-1782.00" },
    cells: { in: "items", columns: ["sku", "description", "quantity", "unitPrice", "amount"], rows: [["RM-001", "Return: Mild-steel flats 40 x 5 mm / lot 07", "1", "-94.00", "-94.00"]], pages: [1] },
    warnings: [],
  },
  "03_manufacturer_registration_scan.pdf": {
    folder: "02_Meridian_Venue_Works", outcome: "ready", type: "gst_registration", visionPages: 1,
    fields: { "registration.legalName": "Arcbeam Rolling Works", "registration.tradeName": "Arcbeam Industrial Steel", "registration.gstin": "05DEMOX0105A1ZX" },
    hand: ["Manufacturer copy - not the seller"], warnings: [{ code: "handwriting" }],
  },
  "04_GST_sectionwise_invoice_register.pdf": {
    folder: "02_Meridian_Venue_Works", outcome: "ready", type: "gst_register",
    // Without the generated rows (see register-truth.mjs), the register's row count and sample cells are still checked.
    rows: { count: 173 }, allRows: REGISTER_ROWS.length ? REGISTER_ROWS : undefined,
    cells: { in: { page: 1 }, columns: ["#", "Section", "Period", "Counterparty", "GSTIN sample", "Place of supply", "Document no.", "Doc date", "Rate", "Taxable INR", "Tax INR", "Gross INR"],
      rows: [["1", "B2B", "Oct 2026", "Mallowleaf Events", "05DEMOX0830D1ZX", "05-Demo district", "MVW-0514", "01/10/2026", "18%", "1,158.00", "208.44", "1,366.44"]] },
    warnings: [],
  },
  "01_cold_chain_service_notice.pdf": {
    folder: "03_Cedar_Fulfilment", outcome: "ready", type: "notice",
    hand: ["Logger export missing - ask depot"], warnings: [{ code: "handwriting" }],
  },
  "02_vendor_agreement_24_pages.pdf": { folder: "03_Cedar_Fulfilment", outcome: "ready", type: "agreement", text: [[1, "Vendor Service Agreement"], [1, "1.1 Applicability"]], warnings: [] },
  "03_mixed_packet_handwritten_receiving_log.pdf": {
    folder: "03_Cedar_Fulfilment", outcome: "ready", type: "other", visionPages: 1,
    cells: { in: { page: 2 }, columns: ["Description", "Qty", "Decision", "Operator remarks"], rows: table(`
      Pallets cold room A|16|accepted|Seal good
      Pallets cold room B|12|accepted|Hold 2 for check
      Thermal sleeves|47|accepted|3 damp
      Blue insulated tubs|29|count check|Count again
      Sealed sample cartons|8|accepted|Logged 09:52
      Temperature loggers|4|review|1 file missing
      Green seals|21|accepted|Carton 3
      Reusable black crates|32|accepted|No damage
      Dry ice boxes|9|review|Do not invoice yet
      Return totes|18|accepted|Tag mix-up
      Cargo straps|13|accepted|One spare
      Foam inserts|48|accepted|See sheet B
      Dock markers|17|accepted|Box wet
      Pallet wrap rolls|22|review|One torn`) },
    text: [[2, "Receiving desk: manual record"], [2, "TC-7713"], [2, "Cedar Fulfilment"], [2, "Hand-filled after unloading"]],
    hand: ["Cross-check logger before closing case. No deadline noted here.", null],
    warnings: [{ code: "handwriting" }, { code: "illegible" }, { code: "handwritten_table" }],
  },
  "01_text_invoice.pdf": {
    folder: "04_OCR_And_Recovery", outcome: "ready", type: "invoice",
    fields: { "invoice.number": "JT-2026-014", "seller.name": "Northbay Supplies", "buyer.name": "Juniper Transit", "total.net": "11590.00", "total.charge": "300.00", "invoice.total": "11890.00" },
    rows: { count: 3, sumOf: "amount", sum: "11590.00" },
    cells: { in: "items", columns: ["description", "quantity", "unitPrice", "amount"], rows: [["Dock labels", "3", "1240.00", "3720.00"], ["Safety tags", "6", null, "1920.00"]], pages: [1, 1] },
    warnings: [],
  },
  "03_scanned_invoice.png": {
    folder: "04_OCR_And_Recovery", outcome: "ready", type: "invoice", visionPages: 1,
    fields: { "invoice.number": "QP-2026-031", "invoice.date": "2026-12-04", "invoice.currency": "INR", "seller.name": "Quartz Paper Co.", "buyer.name": "Pine Studio", "invoice.total": "3250.00" },
    rows: { count: 3, sumOf: "amount", sum: "3240.00" },
    cells: { in: "items", columns: ["description", "quantity", "unitPrice", "amount"], rows: table(`
      Receipt rolls|12|180.00|2,160.00
      Packing sleeves|5|120.00|600.00
      Ink kits|2|240.00|480.00`) },
    text: ["QP-2026-031", "Quartz Paper Co.", "Pine Studio", "3,250.00", "PO 71"],
    hand: ["Recheck freight", null],
    warnings: [{ code: "total_mismatch", difference: "10.00" }, { code: "handwriting" }, { code: "illegible" }],
  },
  "corrupted_invoice_expected_failure.pdf": { folder: "04_OCR_And_Recovery", outcome: "pdf_damaged" },
  "timber_invoice_handwritten_page.png": {
    folder: "04_OCR_And_Recovery", outcome: "ready", type: "invoice", visionPages: 1,
    fields: timberParties, rows: { count: 16, sumOf: "amount", sum: "139876.00" },
    cells: { in: "items", columns: timberColumns, rows: timberRows }, text: timberText,
    hand: ["Recheck freight - hold for review"],
    // Only the first of two pages, so no total is printed on it.
    warnings: [{ code: "handwriting" }, { code: "missing_field" }],
  },
  "timber_invoice_handwritten_rotated.jpg": {
    folder: "04_OCR_And_Recovery", outcome: "ready", type: "invoice", visionPages: 1, rotation: 90,
    fields: timberParties, rows: { count: 16, sumOf: "amount", sum: "139876.00" },
    cells: { in: "items", columns: timberColumns, rows: timberRows }, text: timberText,
    hand: ["Recheck freight - hold for review"],
    warnings: [{ code: "handwriting" }, { code: "missing_field" }],
  },
};
