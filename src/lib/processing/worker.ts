import "server-only";
import { createHash } from "node:crypto";
import { LeaseLostError, ProcessingError, withTimeout, type Extractor, type Indexer } from "./contract";
import { lineIndexer } from "./passages";
import { pdfTextExtractor } from "./pdf-text";
import { createStore, type Job, type Store } from "./store";

// How the time limits fit together: a worker starts no new page after 120 s. Vercel stops the function
// at 170 s. A lease lasts 180 s from its last renewal, so nobody else can be given the job while the
// first worker could still be running its current step.
const BUDGET_MS = 120_000;
const LAST_CLAIM_MS = 90_000; // leaves time to fetch and open the file
const OPEN_MS = 20_000;
const PAGE_MS = 20_000;
const RENEW_MS = 60_000;
const PASSAGES_PER_WRITE = 200;

export type Tools = { store: Store; extractor: Extractor; indexer: Indexer };
type Outcome = { result: "ready" | "yielded" | "lease_lost" } | { result: "failed"; kind: string; code: string };

const log = (event: string, details: object) => console.log(JSON.stringify({ event, ...details })); // ids and codes only

/**
 * Works through due cleanup and jobs until there are none left for it, or its time is up. `startedAt` is
 * when the request arrived, because that is when Vercel's own limit started counting.
 */
export async function runWorker(tools: Partial<Tools> = {}, startedAt = Date.now()) {
  const deadline = startedAt + BUDGET_MS;
  const { store = createStore(), extractor = pdfTextExtractor, indexer = lineIndexer } = tools;
  const outcomes: Outcome[] = [];
  try {
    while (true) {
      await cleanUp(store);
      if (Date.now() >= startedAt + LAST_CLAIM_MS) break;
      const job = await store.claim();
      if (!job) break;
      const started = Date.now();
      const outcome = await processJob({ store, extractor, indexer }, job, deadline);
      log("job", { jobId: job.id, documentId: job.documentId, attempt: job.attempt, ms: Date.now() - started, ...outcome });
      outcomes.push(outcome);
      if (outcome.result === "yielded") break;
    }
  } catch (error) {
    // The queue itself is out of reach. Nothing is lost: leases expire and the scheduler tries again.
    log("worker_stopped", { code: error instanceof ProcessingError ? error.code : (error as Error)?.name });
  }
  return outcomes;
}

async function cleanUp(store: Store) {
  const due = await store.claimCleanup();
  await Promise.all(due.map(({ path, action }) => store.removeObject(path, action).catch(() => log("cleanup_failed", { action }))));
}

/** Takes one job as far as time allows. Finished pages are never read again. */
export async function processJob({ store, extractor, indexer }: Tools, job: Job, deadline: number): Promise<Outcome> {
  const renewal = setInterval(() => void store.renew(job).catch(() => undefined), RENEW_MS);
  try {
    const bytes = await store.readFile(job.path);
    if (createHash("sha256").update(bytes).digest("hex") !== job.sha256) throw new ProcessingError("permanent", "source_changed");

    const opening = extractor.open({ bytes, mediaType: job.mediaType }, { maxPages: job.maxPages });
    const document = await withTimeout(opening, OPEN_MS, () => {
      void opening.then((late) => late.close()).catch(() => undefined);
      return new ProcessingError("transient", "page_timeout");
    });
    const { pageCount } = document;
    try {
      await store.setStage(job, "extraction", pageCount);
      const saved = new Set(job.pagesSaved);
      for (let page = 1; page <= pageCount; page += 1) {
        if (saved.has(page)) continue;
        if (Date.now() >= deadline) {
          await store.yield(job);
          return { result: "yielded" };
        }
        const output = await withTimeout(document.readPage(page), PAGE_MS, () => new ProcessingError("transient", "page_timeout", { page }));
        await store.savePage(job, page, output);
      }
    } finally {
      await document.close().catch(() => undefined);
    }

    await store.setStage(job, "validation");
    const pages = await store.loadPages(job);
    if (pages.length !== pageCount || pages.some(({ page }, index) => page !== index + 1)) throw new ProcessingError("transient", "incomplete_output");
    if (!pages.some(({ content }) => content.lines.length > 0)) throw new ProcessingError("permanent", "no_text");

    await store.setStage(job, "indexing");
    const passages = indexer.build(pages);
    for (let from = 0; from < passages.length; from += PASSAGES_PER_WRITE) {
      await store.savePassages(job, passages.slice(from, from + PASSAGES_PER_WRITE));
    }
    await store.publish(job, passages.length);
    return { result: "ready" };
  } catch (error) {
    if (error instanceof LeaseLostError) return { result: "lease_lost" };
    const failure = error instanceof ProcessingError ? error : new ProcessingError("transient", "unexpected");
    if (failure !== error) log("unexpected_error", { jobId: job.id, name: (error as Error)?.name });
    try {
      await store.fail(job, failure.kind, failure.code, failure.details);
    } catch (reporting) {
      if (reporting instanceof LeaseLostError) return { result: "lease_lost" };
      throw reporting; // the lease will expire and count as a lost worker
    }
    return { result: "failed", kind: failure.kind, code: failure.code };
  } finally {
    clearInterval(renewal);
  }
}
