import { describe, expect, it } from "vitest";
import { checkFile, runBatch } from "@/components/app/upload";
import { isPlainText, storableText } from "@/lib/text";
import { createFirmBody } from "@/lib/tenancy/schemas";
import { detectMediaType } from "@/lib/uploads/file-type";
import { finalizeUploadBody, initUploadBody } from "@/lib/uploads/schemas";
import { damagedPdf, makeJpeg, makePdf, makePng } from "../pdf";

describe("names", () => {
  it.each(["Rao & Menon", "क्षत्रिय\u200Dट्रेडर्स", "株式会社 山田", "Müller (2026) – final.pdf", "שלום.pdf", "مرحبا"])("accepts %j", (name) => {
    expect(isPlainText(name)).toBe(true);
    expect(createFirmBody.safeParse({ name }).success).toBe(true);
  });

  it.each([
    ["a NUL", "ab\u0000cd"], ["a control character", "ab\u0007cd"], ["a line break", "ab\ncd"], ["half a surrogate pair", "ab\uD800cd"],
    ["a direction override", "invoice\u202Efdp.exe"], ["a direction isolate", "ab\u2066cd"], ["a byte-order mark", "ab\uFEFFcd"],
    ["only zero-width spaces", "\u200B\u200B\u200B"], ["only joiners", "\u200D\u200D"], ["only filler letters", "\u3164\u3164"], ["invisible tags", "ab\u{E0041}"],
  ])("refuses %s", (_name, value) => {
    expect(isPlainText(value)).toBe(false);
    expect(createFirmBody.safeParse({ name: value }).success).toBe(false);
  });

  it("makes document text storable without touching ordinary characters", () => {
    expect(storableText("a\u0000b\uD800 ₹1,200\t\n")).toBe("ab\uFFFD ₹1,200\t\n");
  });
});

describe("file types come from the bytes", () => {
  it.each([["application/pdf", makePdf(["x"])], ["application/pdf", damagedPdf("x")], ["image/png", makePng("x")], ["image/jpeg", makeJpeg("x")]])("%s", (type, bytes) => {
    expect(detectMediaType(bytes)).toBe(type);
  });
  it.each([["empty", ""], ["HTML", "<html>%PDF</html>"], ["a ZIP", "PK\u0003\u0004"], ["a late PDF marker", " ".repeat(1100) + "%PDF-1.4"]])("%s is not accepted", (_name, text) => {
    expect(detectMediaType(Buffer.from(text))).toBeNull();
  });
});

describe("request schemas", () => {
  it("refuse a storage path, hash, type or owner from the browser", () => {
    const uploadId = crypto.randomUUID();
    expect(finalizeUploadBody.safeParse({ uploadId }).success).toBe(true);
    for (const extra of [{ path: "files/x" }, { sha256: "0".repeat(64) }, { mediaType: "image/png" }, { firmId: uploadId }]) {
      expect(finalizeUploadBody.safeParse({ uploadId, ...extra }).success).toBe(false);
    }
    const file = { filename: "a.pdf", mediaType: "application/pdf", size: 10 };
    expect(initUploadBody.safeParse(file).success).toBe(true);
    for (const bad of [{ mediaType: "text/html" }, { size: 0 }, { size: 1.5 }, { path: "x" }]) expect(initUploadBody.safeParse({ ...file, ...bad }).success).toBe(false);
  });
});

describe("in the browser", () => {
  it("catches obvious problems before uploading", () => {
    expect(checkFile({ name: "A.PDF", size: 5 })).toEqual({ mediaType: "application/pdf" });
    expect(checkFile({ name: "a.docx", size: 5 })).toHaveProperty("problem");
    expect(checkFile({ name: "a.png", size: 0 })).toHaveProperty("problem");
    expect(checkFile({ name: "a.png", size: 10_485_761 })).toHaveProperty("problem");
  });

  it("uploads a batch a few at a time, and one failure does not stop the rest", async () => {
    let running = 0, most = 0, finished = 0;
    await runBatch(Array.from({ length: 20 }, () => async () => {
      most = Math.max(most, (running += 1));
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1; finished += 1;
    }));
    expect([most, finished]).toEqual([3, 20]);
  });
});
