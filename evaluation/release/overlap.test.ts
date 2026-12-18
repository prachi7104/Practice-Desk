import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { openPdf } from "@/lib/processing/pdf";
import { OVERLAP_SCAN, overlapScanPdf } from "./overlap";

const file = path.join(__dirname, "fixtures", OVERLAP_SCAN);

// Writes the scan once; later runs check the saved file, since rasterising differs between machines.
test("the overlap scan is three pictures with no text layer", async () => {
  if (!existsSync(file)) writeFileSync(file, await overlapScanPdf());
  const bytes = readFileSync(file);
  expect(bytes.length).toBeLessThan(3 * 1024 * 1024);
  const document = await openPdf(new Uint8Array(bytes), 60);
  try {
    expect(document.pageCount).toBe(3);
    for (let page = 1; page <= 3; page += 1) {
      const { items, pictures } = await document.page(page, async ({ items, pictures }) => ({ items, pictures }));
      expect(items).toHaveLength(0);
      expect(pictures.length).toBeGreaterThan(0);
    }
  } finally {
    await document.close();
  }
});
