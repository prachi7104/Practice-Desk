// A three-page scanned delivery register used by `scripts/verify-release.mjs` to show that questions run while a
// document is still being read. Every name, vehicle and number is invented. The pages are pictures with no text
// layer, so each page needs a model read; three pages keep the document in Processing long enough to observe, within
// the per-page and daily model limits. The file is saved in fixtures/ because rasterising differs between machines.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { openPdf } from "@/lib/processing/pdf";
import { makePdf, type Placed } from "../../tests/pdf";

export const OVERLAP_SCAN = "overlap-delivery-register.pdf";
/** Printed on every page, and in no other release-check document. */
export const OVERLAP_RUN = "DR-8803";
export const OVERLAP_VEHICLE = "KA 41 Q 2207";

const STOPS = [
  ["Brindle Hardware Depot", "Hosur Road", "14 cartons"], ["Saltpan Kitchenware", "Old Airport Road", "6 crates"],
  ["Quillmoor Stationers", "Residency Road", "22 bundles"], ["Tamarind Lane Clinic", "Indiranagar", "3 cold boxes"],
  ["Coppervale Textiles", "Peenya Phase 2", "9 bales"], ["Larkspur Bakery Supplies", "Jayanagar", "11 sacks"],
  ["Northgate Auto Parts", "Yeshwanthpur", "5 pallets"], ["Pebblebrook School", "Banashankari", "18 cartons"],
  ["Driftwood Furnishings", "Whitefield", "2 sofas"],
] as const;

function registerPage(page: number): Placed[] {
  const text: Placed[] = [
    { x: 54, y: 60, text: "Halberd Freight Lines - Delivery run register", size: 15 },
    { x: 54, y: 84, text: `Run ${OVERLAP_RUN}   Vehicle ${OVERLAP_VEHICLE}   Page ${page} of 3`, size: 11 },
    { x: 54, y: 120, text: "Stop   Consignee                        Area                   Quantity", size: 10, font: "mono" },
  ];
  STOPS.slice((page - 1) * 3, page * 3).forEach(([who, area, quantity], index) => {
    const stop = String((page - 1) * 3 + index + 1).padStart(2, " ");
    text.push({ x: 54, y: 144 + index * 22, text: `${stop}     ${who.padEnd(32)} ${area.padEnd(22)} ${quantity}`, size: 10, font: "mono" });
  });
  text.push({ x: 54, y: 260, text: page === 3 ? "Run closed at depot. Driver signature on file." : "Continued on next page.", size: 10 });
  return text;
}

/** Renders each page, tilts and speckles it a little, and keeps only the picture. */
export async function overlapScanPdf(): Promise<Buffer> {
  const digital = makePdf([1, 2, 3].map((page) => ({ text: registerPage(page) })));
  const source = await openPdf(new Uint8Array(digital), 3);
  const pages = [];
  try {
    for (let page = 1; page <= 3; page += 1) {
      const flat = await loadImage(await (await source.draw(page, 1400)).encode("png"));
      const canvas = createCanvas(flat.width, flat.height);
      const context = canvas.getContext("2d");
      context.fillStyle = "#f2f0ea";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.save();
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(((page % 2 ? 1.1 : -0.9) * Math.PI) / 180);
      context.drawImage(flat, -flat.width / 2, -flat.height / 2);
      context.restore();
      let state = 8803 + page;
      const next = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32);
      for (let speck = 0; speck < 1500; speck += 1) {
        context.fillStyle = next() < 0.5 ? "rgba(60,60,60,0.5)" : "rgba(255,255,255,0.8)";
        context.fillRect(next() * canvas.width, next() * canvas.height, 1 + next() * 2, 1 + next() * 2);
      }
      const data = Buffer.from(await canvas.encode("jpeg", 70));
      pages.push({ size: [612, 792] as [number, number], jpeg: { data, width: canvas.width, height: canvas.height, box: [0, 0, 612, 792] as [number, number, number, number] } });
    }
  } finally {
    await source.close();
  }
  return makePdf(pages);
}
