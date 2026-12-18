// 50 unique synthetic invoices, plus a 51st, for the local capacity run. Names and numbers are invented.
import { writeFileSync } from "node:fs";
import { makePdf } from "../../tests/pdf.ts";
const out = process.argv[2]!;
const sellers = ["Alder", "Birch", "Cobalt", "Dunmore", "Elmstead", "Fernhill", "Garnet", "Hollin", "Ivybank", "Juno"];
for (let n = 1; n <= 51; n++) {
  const seller = `${sellers[n % 10]} Trading Company ${n}`;
  const qty = n + 2, rate = 100 + n * 7, net = qty * rate, tax = Math.round(net * 0.18), total = net + tax;
  const pages = [{ text: [
    { x: 60, y: 60, text: "TAX INVOICE", size: 16 },
    { x: 60, y: 100, text: `Invoice No. CAP-${String(n).padStart(4, "0")}` },
    { x: 60, y: 116, text: `Invoice Date: ${String((n % 27) + 1).padStart(2, "0")} October 2026` },
    { x: 60, y: 140, text: `Seller: ${seller}` },
    { x: 60, y: 156, text: `Buyer: Capacity Test Client ${n % 4}` },
    { x: 60, y: 190, text: "Description" }, { x: 300, y: 190, text: "Qty" }, { x: 360, y: 190, text: "Rate" }, { x: 440, y: 190, text: "Amount" },
    { x: 60, y: 208, text: `Packing crates type ${n}` }, { x: 300, y: 208, text: String(qty) }, { x: 360, y: 208, text: rate.toFixed(2) }, { x: 440, y: 208, text: net.toFixed(2) },
    { x: 300, y: 240, text: "Taxable value" }, { x: 440, y: 240, text: net.toFixed(2) },
    { x: 300, y: 256, text: "GST 18%" }, { x: 440, y: 256, text: tax.toFixed(2) },
    { x: 300, y: 272, text: "Invoice total" }, { x: 440, y: 272, text: total.toFixed(2) },
    { x: 60, y: 310, text: `Payment is due within ${10 + (n % 20)} days of the invoice date.` },
  ] }];
  writeFileSync(`${out}/cap-${String(n).padStart(2, "0")}.pdf`, makePdf(pages));
}
