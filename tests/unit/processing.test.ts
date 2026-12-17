import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { contentSecurityPolicy } from "@/lib/http/csp";
import { LeaseLostError, OutOfTimeError, ProcessingError, type ExtractedPage, type PageContent } from "@/lib/processing/contract";
import type { Reader } from "@/lib/processing/reader";
import { isFromScheduler, signRun } from "@/lib/processing/scheduler-signature";
import type { Job, Store } from "@/lib/processing/store";
import { processJob } from "@/lib/processing/worker";
import { pageOf } from "../pages";

describe("the worker", () => {
  const WORDS = ["Alpha", "Bravo", "Charlie"];
  const bytes = new Uint8Array([1, 2, 3]);
  const job: Job = { id: "j", lease: "l", documentId: "d", path: "p", mediaType: "application/pdf", sha256: createHash("sha256").update(bytes).digest("hex"), attempt: 1, maxPages: 60, pagesSaved: [] };
  const readerOf = (pageCount: number, readPage = async (number: number, until: number): Promise<ExtractedPage> => { void until; return pageOf(WORDS[number - 1]!); }): Reader => ({ open: async () => ({ pageCount, readPage, close: async () => undefined }) });
  const modelFor = () => { throw new Error("no model in these tests"); };

  function fakeStore(overrides: Partial<Store> = {}) {
    const saved = new Map<number, ExtractedPage>();
    const store = {
      readFile: vi.fn(async () => bytes), renew: vi.fn(async () => undefined), setStage: vi.fn(async () => undefined),
      savePage: vi.fn(async (_job: unknown, number: number, output: ExtractedPage) => void saved.set(number, output)),
      loadPages: vi.fn(async () => [...saved].sort(([a], [b]) => a - b).map(([page, output]) => ({ page, ...output }))),
      saveExtraction: vi.fn(async () => undefined), savePassages: vi.fn(async () => undefined), publish: vi.fn(async () => undefined), fail: vi.fn(async () => undefined), yield: vi.fn(async () => undefined),
      ...overrides,
    };
    return { store: store as unknown as Store, mocks: store };
  }

  it("reads, checks, indexes and publishes", async () => {
    const { store, mocks } = fakeStore();
    expect(await processJob({ store, reader: readerOf(3), modelFor }, job, Date.now())).toEqual({ result: "ready" });
    expect(vi.mocked(mocks.setStage).mock.calls.map((call) => (call as unknown[])[1])).toEqual(["extraction", "validation", "indexing"]);
    expect(store.saveExtraction).toHaveBeenCalledBefore(vi.mocked(store.savePassages));
    expect(store.publish).toHaveBeenCalledWith(job, 3, 0);
  });

  it("starts no page after its time is up, and resumes without rereading finished pages", async () => {
    const { store } = fakeStore();
    const read: number[] = [];
    const reader = readerOf(3, async (number) => { read.push(number); return pageOf(WORDS[number - 1]!); });
    expect(await processJob({ store, reader, modelFor }, job, Date.now() - 121_000)).toEqual({ result: "yielded" });
    expect(read).toEqual([]);
    expect(store.fail).not.toHaveBeenCalled();
    await store.savePage(job, 1, pageOf("Alpha"));
    expect(await processJob({ store, reader, modelFor }, { ...job, pagesSaved: [1] }, Date.now())).toEqual({ result: "ready" });
    expect(read).toEqual([2, 3]);
  });

  it("hands the job back cleanly when a page has no time left for a model call", async () => {
    const { store } = fakeStore();
    const reader = readerOf(2, async (number) => { if (number === 2) throw new OutOfTimeError(); return pageOf("One"); });
    expect(await processJob({ store, reader, modelFor }, job, Date.now())).toEqual({ result: "yielded" });
    expect(store.savePage).toHaveBeenCalledTimes(1);
    expect(store.yield).toHaveBeenCalledTimes(1);
    expect(store.fail).not.toHaveBeenCalled();
    expect(store.publish).not.toHaveBeenCalled();
  });

  it("writes nothing more once its lease is gone", async () => {
    const { store } = fakeStore({ savePage: vi.fn(async () => { throw new LeaseLostError(); }) as never });
    expect(await processJob({ store, reader: readerOf(2), modelFor }, job, Date.now())).toEqual({ result: "lease_lost" });
    expect(store.fail).not.toHaveBeenCalled();
    expect(store.publish).not.toHaveBeenCalled();
  });

  const empty: PageContent = { version: 2, lines: [], blocks: [], tables: [] };
  it.each([
    ["a stored file that changed", { job: { ...job, sha256: "0" } }, "permanent", "source_changed"],
    ["a file with no text at all", { reader: readerOf(1, async () => ({ ...pageOf(""), content: empty })) }, "permanent", "no_text"],
    ["a page in a shape that is not allowed", { reader: readerOf(1, async () => ({ ...pageOf("x"), content: { ...empty, version: 1 } as never })) }, "transient", "unexpected"],
    ["an unexpected bug", { reader: readerOf(1, async () => { throw new TypeError("secret detail"); }) }, "transient", "unexpected"],
    ["a provider that asks for time", { reader: readerOf(1, async () => { throw new ProcessingError("deferred", "model_busy", { waitSeconds: 9 }); }) }, "deferred", "model_busy"],
  ])("reports %s", async (_name, changes, kind, code) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { store, mocks } = fakeStore();
    const given = { job, reader: readerOf(1), ...changes };
    expect(await processJob({ store, reader: given.reader, modelFor }, given.job, Date.now())).toEqual({ result: "failed", kind, code });
    expect((vi.mocked(mocks.fail).mock.calls[0] as unknown[]).slice(0, 3)).toEqual([given.job, kind, code]);
    expect(store.publish).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret detail");
  });

  it("gives up on a page that hangs, while its lease is still its own", async () => {
    vi.useFakeTimers();
    const { store } = fakeStore();
    const result = processJob({ store, reader: readerOf(1, () => new Promise(() => undefined)), modelFor }, job, Date.now());
    await vi.advanceTimersByTimeAsync(95_001);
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
    // A server without the secret trusts nobody, not even a signature made with an empty one.
    for (const key of [""]) expect(isFromScheduler(new Headers({ "x-worker-time": time, "x-worker-signature": signRun(time, "") }), now, key)).toBe(false);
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
