import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { LeaseLostError, ProcessingError, type Extractor } from "@/lib/processing/contract";
import { lineIndexer } from "@/lib/processing/passages";
import { pdfTextExtractor, toLines } from "@/lib/processing/pdf-text";
import { isFromScheduler, signRun } from "@/lib/processing/scheduler-signature";
import type { Job, Store } from "@/lib/processing/store";
import { processJob } from "@/lib/processing/worker";
import { contentSecurityPolicy } from "@/lib/http/csp";
import { damagedPdf, makePdf } from "../pdf";

const open = (bytes: Uint8Array, mediaType = "application/pdf", maxPages = 60) => pdfTextExtractor.open({ bytes, mediaType }, { maxPages });
const codeOf = (work: Promise<unknown>) => work.then(() => "accepted", (error: ProcessingError) => `${error.kind}:${error.code}`);
async function readAll(bytes: Uint8Array) {
  const document = await open(bytes);
  try {
    const pages = [];
    for (let page = 1; page <= document.pageCount; page += 1) pages.push(await document.readPage(page));
    return pages;
  } finally {
    await document.close();
  }
}

describe("reading PDFs", () => {
  it("returns each page's text in order, with boxes inside the page", async () => {
    const pages = await readAll(makePdf([{ lines: ["Invoice RM-071", "Steel 45 KG"] }, "Second page"]));
    expect(pages.map((page) => page.content.lines.map((line) => line.text))).toEqual([["Invoice RM-071", "Steel 45 KG"], ["Second page"]]);
    for (const value of pages[0]!.content.lines.flatMap((line) => line.box)) expect(value >= 0 && value <= 1).toBe(true);
    expect(pages[0]!.content.lines[0]!.box[1]).toBeLessThan(pages[0]!.content.lines[1]!.box[1]);
  });

  it("gives identical output when asked again", async () => {
    const bytes = makePdf(["One", "Two"]);
    expect(await readAll(bytes)).toEqual(await readAll(bytes));
  });

  it.each([
    ["damaged", () => damagedPdf("x"), "permanent:pdf_damaged"],
    ["password-protected", () => readFileSync("tests/fixtures/password-protected.pdf"), "permanent:pdf_encrypted"],
    ["61 pages", () => makePdf(Array(61).fill("x")), "permanent:too_many_pages"],
    ["60 pages", () => makePdf(Array(60).fill("x")), "accepted"],
  ])("%s", async (_name, bytes, expected) => {
    expect(await codeOf(open(bytes()).then((document) => document.close()))).toBe(expected);
  });

  it.each([
    ["a page that is only a picture", { images: [[0, 0, 612, 792]] }, "permanent:vision_not_available"],
    ["text beside a large picture", { lines: ["Total"], images: [[0, 0, 612, 400]] }, "permanent:vision_not_available"],
    ["text beside a picture cut into strips", { lines: ["Total"], images: [0, 1, 2, 3, 4].map((strip) => [0, strip * 60, 612, 60]) }, "permanent:vision_not_available"],
    ["a filled-in form field", { lines: ["Amount due"], field: { type: "Tx", text: "4,500.00" } }, "permanent:unread_content"],
    ["text whose font has no usable characters", { lines: ["Total"], unmapped: "Amount due 4,500.00" }, "permanent:unread_content"],
    ["nothing but such text", { unmapped: "Amount due" }, "permanent:unread_content"],
    ["a digital signature", { lines: ["Total"], field: { type: "Sig", text: "Signed by Asha Rao" } }, "accepted"],
    ["shapes with no text", { drawing: true }, "permanent:vision_not_available"],
    ["text with a small logo", { lines: ["Total"], images: [[400, 700, 100, 60]] }, "accepted"],
  ] as const)("never passes off a partly read page as complete: %s", async (_name, page, expected) => {
    expect(await codeOf(readAll(makePdf([page as never])))).toBe(expected);
  });

  it("reports what it skipped", async () => {
    const [logo, blank, signed] = await readAll(makePdf([{ lines: ["Total"], images: [[400, 700, 100, 60]] }, {}, { lines: ["Total"], field: { type: "Sig", text: "Signed" } }]));
    expect(logo!.warnings).toMatchObject([{ code: "image_not_read" }]);
    expect(blank).toMatchObject({ content: { lines: [] }, warnings: [{ code: "blank_page" }] });
    expect(signed!.warnings).toEqual([{ code: "signature_not_read" }]);
  });

  it("refuses images until scans can be read", async () => {
    expect(await codeOf(open(new Uint8Array([1]), "image/png"))).toBe("permanent:vision_not_available");
  });

  it("keeps wide gaps as column breaks", () => {
    const item = (text: string, x: number) => ({ text, x, y: 10, width: 20, height: 10 });
    expect(toLines([item("Qty", 200), item("Steel", 0), item("rod", 23)], 600, 800)[0]!.text).toBe("Steel rod\tQty");
  });
});

describe("passages", () => {
  const content = (...lines: string[]) => ({ version: 1 as const, lines: lines.map((text) => ({ text, box: [0, 0, 1, 1] as [number, number, number, number] })) });

  it("cover every line once, in order, without crossing a page", () => {
    const long = Array.from({ length: 40 }, (_, index) => `Line ${index + 1} ${"x".repeat(60)}`);
    const passages = lineIndexer.build([{ page: 1, content: content(...long) }, { page: 2, content: content("Alone") }, { page: 3, content: content() }]);
    expect(passages.map((passage) => passage.seq)).toEqual(passages.map((_, index) => index + 1));
    const first = passages.filter((passage) => passage.page === 1);
    expect(first.length).toBeGreaterThan(1);
    expect(first.map((passage) => passage.text).join("\n").split("\n")).toEqual(long);
    expect(first.flatMap((passage) => [passage.line_start, passage.line_end])).toEqual([...first.flatMap((passage, index) => [index ? first[index - 1]!.line_end + 1 : 1, passage.line_end])]);
    expect(passages.at(-1)).toMatchObject({ page: 2, text: "Alone", line_start: 1, line_end: 1 });
  });

  it("split a very long line rather than fail", () => {
    const passages = lineIndexer.build([{ page: 1, content: content("y".repeat(9000)) }]);
    expect(passages.map((passage) => passage.text.length)).toEqual([4000, 4000, 1000]);
  });
});

describe("the worker", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const job: Job = { id: "j", lease: "l", documentId: "d", path: "p", mediaType: "application/pdf", sha256: createHash("sha256").update(bytes).digest("hex"), attempt: 1, maxPages: 60, pagesSaved: [] };
  const page = (text: string) => ({ method: "text" as const, extractor: "fake", width: 1, height: 1, content: { version: 1 as const, lines: [{ text, box: [0, 0, 1, 1] as [number, number, number, number] }] }, warnings: [] });
  const extractor = (pageCount: number, readPage = async (number: number) => page(`Page ${number}`)): Extractor => ({ open: async () => ({ pageCount, readPage, close: async () => undefined }) });

  function fakeStore(overrides: Partial<Store> = {}) {
    const saved = new Map<number, ReturnType<typeof page>>();
    const store = {
      readFile: vi.fn(async () => bytes), renew: vi.fn(async () => undefined), setStage: vi.fn(async () => undefined),
      savePage: vi.fn(async (_job: unknown, number: number, output: ReturnType<typeof page>) => void saved.set(number, output)),
      loadPages: vi.fn(async () => [...saved].sort(([a], [b]) => a - b).map(([number, output]) => ({ page: number, content: output.content }))),
      savePassages: vi.fn(async () => undefined), publish: vi.fn(async () => undefined), fail: vi.fn(async () => undefined), yield: vi.fn(async () => undefined),
      ...overrides,
    };
    return { store: store as unknown as Store, mocks: store };
  }
  const later = () => Date.now() + 60_000;

  it("reads, checks, indexes and publishes", async () => {
    const { store, mocks } = fakeStore();
    expect(await processJob({ store, extractor: extractor(3), indexer: lineIndexer }, job, later())).toEqual({ result: "ready" });
    expect(vi.mocked(mocks.setStage).mock.calls.map((call) => call[1])).toEqual(["extraction", "validation", "indexing"]);
    expect(store.publish).toHaveBeenCalledWith(job, 3);
  });

  it("hands the job back when time is up, and resumes without rereading finished pages", async () => {
    const { store } = fakeStore();
    const read = vi.fn(async (number: number) => page(`Page ${number}`));
    let deadline = later();
    const slow = extractor(3, async (number) => { if (number === 2) deadline = 0; return read(number); });
    const clock = vi.spyOn(Date, "now").mockImplementation(() => (deadline === 0 ? 2 : 1));
    expect(await processJob({ store, extractor: slow, indexer: lineIndexer }, job, 2)).toEqual({ result: "yielded" });
    clock.mockRestore();
    expect(store.fail).not.toHaveBeenCalled();
    expect(await processJob({ store, extractor: extractor(3, read), indexer: lineIndexer }, { ...job, pagesSaved: [1, 2] }, later())).toEqual({ result: "ready" });
    expect(read.mock.calls.map(([number]) => number)).toEqual([1, 2, 3]);
  });

  it("writes nothing more once its lease is gone", async () => {
    const { store } = fakeStore({ savePage: vi.fn(async () => { throw new LeaseLostError(); }) as never });
    expect(await processJob({ store, extractor: extractor(2), indexer: lineIndexer }, job, later())).toEqual({ result: "lease_lost" });
    expect(store.fail).not.toHaveBeenCalled();
    expect(store.publish).not.toHaveBeenCalled();
  });

  it.each([
    ["a stored file that changed", { job: { ...job, sha256: "0" } }, "permanent", "source_changed"],
    ["a file with no text at all", { extractor: extractor(1, async () => ({ ...page(""), content: { version: 1 as const, lines: [] } })) }, "permanent", "no_text"],
    ["an unexpected bug", { extractor: extractor(1, async () => { throw new TypeError("secret detail"); }) }, "transient", "unexpected"],
    ["a provider that asks for time", { extractor: extractor(1, async () => { throw new ProcessingError("deferred", "rate_limited", { waitSeconds: 9 }); }) }, "deferred", "rate_limited"],
  ])("reports %s", async (_name, changes, kind, code) => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { store, mocks } = fakeStore();
    const given = { job, extractor: extractor(1), ...changes };
    expect(await processJob({ store, extractor: given.extractor, indexer: lineIndexer }, given.job, later())).toEqual({ result: "failed", kind, code });
    expect(vi.mocked(mocks.fail).mock.calls[0]!.slice(0, 3)).toEqual([given.job, kind, code]);
    expect(store.publish).not.toHaveBeenCalled();
  });

  it("gives up on a page that hangs", async () => {
    vi.useFakeTimers();
    const { store } = fakeStore();
    const result = processJob({ store, extractor: extractor(1, () => new Promise(() => undefined)), indexer: lineIndexer }, job, later());
    await vi.advanceTimersByTimeAsync(20_001);
    expect(await result).toMatchObject({ result: "failed", code: "page_timeout" });
    vi.useRealTimers();
  });
});

describe("the scheduler's signature", () => {
  const secret = "s".repeat(40), now = 1_800_000_000_000, time = "1800000000";
  const check = (t: string, signature: string, at = now, key: string | undefined = secret) => isFromScheduler(new Headers({ "x-worker-time": t, "x-worker-signature": signature }), at, key);

  it("is accepted for five minutes", () => {
    expect(check(time, signRun(time, secret))).toBe(true);
    expect(check(time, signRun(time, secret), now + 299_000)).toBe(true);
    expect(check(time, signRun(time, secret), now + 301_000)).toBe(false);
    expect(check(time, signRun(time, secret), now - 301_000)).toBe(false);
  });
  it("is refused when missing, wrong, malformed or moved to another time", () => {
    expect(isFromScheduler(new Headers(), now, secret)).toBe(false);
    for (const bad of ["", "zz", signRun(time, "other"), signRun("1800000001", secret), signRun(time, secret).slice(2)]) expect(check(time, bad)).toBe(false);
  });
});

describe("script policy", () => {
  it("allows only scripts with this request's nonce in production", () => {
    const policy = contentSecurityPolicy("abc", "https://x.supabase.co", false);
    expect(policy).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic';");
    expect(policy).not.toMatch(/unsafe-/);
    expect(policy).toContain("connect-src 'self' https://x.supabase.co;");
  });
});
