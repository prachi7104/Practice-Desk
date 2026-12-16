import { isActive, type DocumentView } from "@/lib/documents/view";
import { ApiError } from "./api";

/** `stale`: the last check failed and will be repeated. `gone`: this person can no longer open the client. */
export type FeedProblem = "stale" | "gone" | null;

const FASTEST_MS = 2_000;
const SLOWEST_MS = 15_000;

/**
 * Keeps one workspace's list current. It asks more slowly while nothing changes, pauses while the tab
 * is hidden, and stops once every document has finished. After `stop`, nothing it was waiting for is
 * ever shown, so a slow answer for one client cannot appear under another.
 */
export function watchDocuments({ load, show, report, isHidden }: {
  load: (signal: AbortSignal) => Promise<DocumentView[]>;
  show: (documents: DocumentView[]) => void;
  report: (problem: FeedProblem) => void;
  isHidden: () => boolean;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let stopped = false;
  let delay = FASTEST_MS;
  let last = "";

  async function refresh() {
    if (stopped) return;
    clearTimeout(timer);
    request?.abort(); // only the newest question may answer
    const current = (request = new AbortController());
    let active = true;
    try {
      const documents = await load(current.signal);
      if (stopped || current.signal.aborted) return;
      const seen = JSON.stringify(documents);
      delay = seen === last ? Math.min(delay * 1.5, SLOWEST_MS) : FASTEST_MS;
      last = seen;
      active = documents.some(isActive);
      show(documents);
      report(null);
    } catch (error) {
      if (stopped || current.signal.aborted) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        show([]);
        return report("gone");
      }
      delay = Math.min(delay * 2, SLOWEST_MS);
      report("stale");
    }
    if (active && !isHidden()) timer = setTimeout(refresh, delay);
  }

  return {
    refresh,
    stop() {
      stopped = true;
      clearTimeout(timer);
      request?.abort();
    },
  };
}
