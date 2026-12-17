// Made-up documents in layouts unlike the supplied samples, and unlike each other. They exist to catch rules
// that only work for one supplier's design. Expected values stand beside each one.
import { makePdf, widthOf, type Placed } from "./pdf";

const left = (x: number, y: number, text: string, size = 10): Placed => ({ x, y, text, size });
const right = (x: number, y: number, text: string, size = 10): Placed => ({ x: x - widthOf(text, size), y, text, size });
const centre = (x: number, y: number, text: string, size = 10): Placed => ({ x: x - widthOf(text, size) / 2, y, text, size });

/**
 * A studio invoice in dollars. The seller appears only as a letterhead, numbers are aligned on the right,
 * long descriptions wrap, and the second page carries on the table without repeating its headings.
 */
export function studioInvoice() {
  const rows: [string[], string, string, string][] = [
    [["Brand workshop, two half-day", "sessions with follow-up notes"], "2", "640.00", "1,280.00"],
    [["Logo drafts"], "3", "215.50", "646.50"],
    [["Signage survey of the north", "and south entrances, including", "measured drawings"], "1", "980.00", "980.00"],
    [["Type licence"], "12", "18.25", "219.00"],
    [["Sample prints"], "40", "0.00", "0.00"],
    [["Courier"], "1", "34.10", "34.10"],
  ];
  const continued: [string[], string, string, string][] = [
    [["Site visits"], "4", "120.00", "480.00"],
    [["Photo retouching for the launch", "catalogue"], "25", "7.40", "185.00"],
    [["Archive box"], "2", "16.00", "32.00"],
  ];
  const draw = (list: typeof rows, from: number) => {
    const text: Placed[] = [];
    let y = from;
    for (const [lines, quantity, price, amount] of list) {
      lines.forEach((line, at) => text.push(left(60, y + at * 12, line)));
      text.push(right(370, y, quantity), right(460, y, price), right(550, y, amount));
      y += lines.length * 12 + 10;
    }
    return { text, y };
  };
  const first = draw(rows, 262), second = draw(continued, 80);
  return {
    bytes: makePdf([
      { text: [
        left(60, 60, "Harbour & Finch Studio", 20), left(60, 78, "14 Quay Street, Port Ellis"), right(550, 60, "INVOICE", 14),
        left(380, 110, "Invoice no."), right(550, 110, "HF-2209"), left(380, 126, "Issued"), right(550, 126, "14 March 2026"), left(380, 142, "Due"), right(550, 142, "13 April 2026"),
        left(60, 126, "Billed to"), left(60, 140, "Osprey Outdoor Ltd"), left(60, 154, "Unit 9, Kestrel Park"),
        left(60, 240, "Description"), right(370, 240, "Qty"), right(460, 240, "Unit price"), right(550, 240, "Amount (USD)"),
        ...first.text,
      ], rules: [[60, 246, 550, 246]] },
      { text: [
        ...second.text,
        left(380, second.y + 20, "Subtotal"), right(550, second.y + 20, "3,856.60"),
        left(380, second.y + 36, "Discount"), right(550, second.y + 36, "-156.60"),
        left(380, second.y + 52, "Delivery"), right(550, second.y + 52, "45.00"),
        left(380, second.y + 68, "Sales tax 8%"), right(550, second.y + 68, "296.00"),
        left(380, second.y + 88, "Total due", 12), right(550, second.y + 88, "4,041.00", 12),
      ] },
    ]),
    expected: {
      type: "invoice", number: "HF-2209", date: "2026-03-14", currency: "USD", seller: "Harbour & Finch Studio", buyer: "Osprey Outdoor Ltd",
      rows: [...rows, ...continued].map(([lines, quantity, price, amount]) => [lines.join(" "), quantity, price, amount].map((value) => value.replaceAll(",", at(value)))),
      total: "4041.00",
    },
  };
}
const at = (value: string) => (/^[\d,.-]+$/.test(value) ? "" : ",");

/**
 * A works invoice in euros with the parties in three boxes side by side, centred columns inside ruled lines,
 * no unit price on some rows, a stated zero on another, and a line whose amount is wrong by 10.00.
 */
export function worksInvoice() {
  const centres = [75, 190, 300, 350, 410, 480, 545];
  const heads = ["Item", "Particulars", "Nos.", "UoM", "Rate", "Disc.", "Value"];
  const rows: (string | null)[][] = [
    ["A-17", "Steel gate hinge", "6", "pcs", "24.50", "10%", "132.30"],
    ["A-18", "Gate closer", "2", "pcs", "61.00", null, "122.00"],
    ["B-02", "Fitting, agreed sum", null, null, null, null, "350.00"],
    ["B-03", "Warranty extension", "1", "yr", "0.00", null, "0.00"],
    ["C-40", "Anti-rust primer", "3", "tin", "18.00", null, "64.00"],
  ];
  const text: Placed[] = [
    centre(306, 50, "TAX INVOICE", 16),
    left(60, 90, "From", 9), left(230, 90, "Invoice to", 9), left(400, 90, "Deliver to", 9),
    left(60, 104, "Marrow Gateworks"), left(230, 104, "Lindqvist Farms"), left(400, 104, "Lindqvist Barn 3"),
    left(60, 118, "VAT: none"), left(230, 118, "Mill Lane"), left(400, 118, "East Track"),
    left(60, 150, "Invoice number: MG/2026/0447"), left(230, 150, "Invoice date: 02.05.2026"), left(400, 150, "Made by: Oxbridge Forge"),
    ...heads.map((head, column) => centre(centres[column]!, 190, head)),
    ...rows.flatMap((row, index) => row.flatMap((cell, column) => (cell === null ? [] : [centre(centres[column]!, 210 + index * 20, cell)]))),
    left(380, 330, "Net"), right(570, 330, "EUR 668.30"), left(380, 346, "VAT 20%"), right(570, 346, "EUR 133.66"), left(380, 362, "Amount payable"), right(570, 362, "EUR 801.96"),
  ];
  const rules = [176, 196, 216, 236, 256, 276, 296].map((y): [number, number, number, number] => [50, y, 575, y]);
  return {
    bytes: makePdf([{ text, rules: [...rules, ...[50, 100, 280, 325, 375, 445, 512, 575].map((x): [number, number, number, number] => [x, 176, x, 296])] }]),
    expected: {
      type: "invoice", number: "MG/2026/0447", date: "2026-05-02", currency: "EUR", seller: "Marrow Gateworks", buyer: "Lindqvist Farms", consignee: "Lindqvist Barn 3", manufacturer: "Oxbridge Forge",
      rows, total: "801.96",
    },
  };
}
