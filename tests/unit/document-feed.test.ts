import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/components/app/api";
import { watchDocuments, type FeedProblem } from "@/components/app/document-feed";
import { describeStatus, type DocumentView } from "@/lib/documents/view";

const doc = (changes: Partial<DocumentView> = {}): DocumentView => ({
  id: "1", filename: "a.pdf", mediaType: "application/pdf", sizeBytes: 1, status: "processing", stage: "extraction", failedStage: null, problem: null,
  attempts: 1, nextAttemptAt: null, pageCount: 4, pagesDone: 1, createdAt: "", readyAt: null, type: null, reviewCount: 0, refreshing: false, ...changes,
});
function setup(load: (signal: AbortSignal) => Promise<DocumentView[]>) {
  const shown: DocumentView[][] = [], errors: FeedProblem[] = [];
  const page = { hidden: false };
  return { shown, errors, page, feed: watchDocuments({ load, show: (documents) => shown.push(documents), report: (problem) => errors.push(problem), isHidden: () => page.hidden }) };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("never shows an answer that arrives after switching client", async () => {
  let answer!: (documents: DocumentView[]) => void;
  const { feed, shown, errors } = setup(() => new Promise((resolve) => { answer = resolve; }));
  const pending = feed.refresh();
  feed.stop();
  answer([doc({ filename: "other client.pdf" })]);
  await pending;
  await vi.runAllTimersAsync();
  expect([shown, errors]).toEqual([[], []]);
  await feed.refresh();
  expect(shown).toEqual([]);
});

it("ignores an older answer that overtakes a newer one", async () => {
  const answers: ((documents: DocumentView[]) => void)[] = [];
  const { feed, shown } = setup(() => new Promise((resolve) => { answers.push(resolve); }));
  const first = feed.refresh(), second = feed.refresh();
  answers[1]!([doc({ status: "ready" })]);
  answers[0]!([doc({ status: "queued" })]);
  await Promise.all([first, second]);
  expect(shown.map(([only]) => only!.status)).toEqual(["ready"]);
});

it("slows down while nothing changes, and stops when everything has finished", async () => {
  let current = [doc()];
  const load = vi.fn(async () => current);
  const { feed } = setup(load);
  await feed.refresh();
  await vi.advanceTimersByTimeAsync(60_000);
  const calls = load.mock.calls.length;
  expect(calls).toBeGreaterThan(4);
  expect(calls).toBeLessThan(12);
  current = [doc({ status: "ready" })];
  await vi.advanceTimersByTimeAsync(15_000);
  const settled = load.mock.calls.length;
  await vi.advanceTimersByTimeAsync(600_000);
  expect(load.mock.calls.length).toBe(settled);
});

it("pauses while the tab is hidden and reports a lost connection", async () => {
  const load = vi.fn(async () => [doc()]);
  const { feed, page, errors } = setup(load);
  page.hidden = true;
  await feed.refresh();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(load).toHaveBeenCalledTimes(1);
  load.mockRejectedValueOnce(new Error("offline"));
  await feed.refresh();
  expect(errors).toEqual([null, "stale"]);
});

it("clears the list and stops once access is gone", async () => {
  const load = vi.fn(async () => [doc()]);
  const { feed, shown, errors } = setup(load);
  await feed.refresh();
  load.mockRejectedValueOnce(new ApiError(404, "Not found"));
  await vi.advanceTimersByTimeAsync(600_000);
  expect(load).toHaveBeenCalledTimes(2);
  expect(shown.at(-1)).toEqual([]);
  expect(errors.at(-1)).toBe("gone");
});

it("tells people where a file failed, why, and whether it is waiting", () => {
  expect(describeStatus(doc()).detail).toBe("1 of 4 pages read");
  expect(describeStatus(doc({ status: "ready", pageCount: 1 }))).toEqual({ label: "Ready", detail: "1 page" });
  const problem = { code: "pdf_damaged", message: "This PDF is damaged.", page: 2 };
  expect(describeStatus(doc({ status: "failed", failedStage: "extraction", problem })).detail).toBe("Stopped while reading the file. Page 2: This PDF is damaged.");
  expect(describeStatus(doc({ status: "failed", failedStage: "indexing", problem })).detail).toContain("making it searchable");
  expect(describeStatus(doc({ status: "queued", problem })).detail).toContain("Trying again automatically");
});
