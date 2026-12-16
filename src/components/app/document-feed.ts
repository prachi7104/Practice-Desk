import { isActive, type DocumentView } from "@/lib/documents/view";

const FASTEST_MS = 2_000;
const SLOWEST_MS = 15_000;

/**
 * Keeps one workspace's list current. It asks more slowly while nothing changes, pauses while the tab
 * is hidden, and stops once every document has finished. After `stop`, nothing it was waiting for is
 * ever shown, so a slow answer for one client cannot appear under another.
 */
export function watchDocuments({ load, show, showError, isHidden }: {
  load: (signal: AbortSignal) => Promise<DocumentView[]>;
  show: (documents: DocumentView[]) => void;
  showError: (failed: boolean) => void;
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
      showError(false);
    } catch {
      if (stopped || current.signal.aborted) return;
      delay = Math.min(delay * 2, SLOWEST_MS);
      showError(true);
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
