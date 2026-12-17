"use client";

import { ArrowUp, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { summarizeDocuments } from "@/lib/documents/summary";
import type { DocumentView } from "@/lib/documents/view";
import { api, messageOf } from "./api";
import { watchDocuments, type FeedProblem } from "./document-feed";
import { MetricCard } from "./document-metrics";
import { DocumentsTable } from "./documents-table";
import { checkFile, MAX_BATCH, runBatch, uploadFile } from "./upload";

type Upload = {
  key: string;
  name: string;
  state: "waiting" | "sending" | "checking" | "done" | "failed" | "cancelled";
  share: number;
  note: string | null;
};

/** Mount with a key of the workspace id: switching clients then discards everything held here. */
export function DocumentManager({ workspaceId, workspaceName, canRetry, initial }: {
  workspaceId: string; workspaceName: string; canRetry: boolean; initial: DocumentView[];
}) {
  const [documents, setDocuments] = useState(initial);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [problem, setProblem] = useState<FeedProblem>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const feed = useRef<ReturnType<typeof watchDocuments> | null>(null);
  const session = useRef<AbortController | null>(null);
  const transfers = useRef(new Map<string, AbortController>());

  useEffect(() => {
    // An upload chosen the moment the page became interactive may already have opened the session; keep it.
    const open = session.current && !session.current.signal.aborted ? session.current : null;
    const controller = (session.current = open ?? new AbortController());
    const running = transfers.current;
    const watcher = (feed.current = watchDocuments({
      load: async (signal) => (await api<{ documents: DocumentView[] }>(`/api/workspaces/${workspaceId}/documents`, "GET", undefined, signal)).documents,
      show: setDocuments,
      report: (nextProblem) => {
        if (nextProblem === "gone") {
          controller.abort();
          for (const transfer of running.values()) transfer.abort();
        }
        setProblem(nextProblem);
      },
      isHidden: () => document.hidden,
    }));
    const onVisible = () => { if (!document.hidden) void watcher.refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    void watcher.refresh(); // Back can restore an older copy of the list.
    return () => {
      controller.abort();
      for (const transfer of running.values()) transfer.abort();
      running.clear();
      watcher.stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [workspaceId]);

  async function add(files: File[]) {
    // Never drop a selection made before the effect below has run: open the session here instead.
    const scope = (session.current ??= new AbortController()).signal;
    if (scope.aborted) return;
    setError(null);
    if (files.length > MAX_BATCH) return setError(`Choose up to ${MAX_BATCH} files at a time.`);
    const batch = files.map((file) => {
      const key = crypto.randomUUID();
      const controller = new AbortController();
      transfers.current.set(key, controller);
      return { file, key, controller };
    });
    const change = (key: string, patch: Partial<Upload>) => {
      if (!scope.aborted) setUploads((all) => all.map((upload) => (upload.key === key ? { ...upload, ...patch } : upload)));
    };
    setUploads((all) => [...batch.map(({ file, key }) => ({ key, name: file.name, state: "waiting" as const, share: 0, note: null })), ...all.filter(inProgress)]);

    await runBatch(batch.map(({ file, key, controller }) => async () => {
      const { signal } = controller;
      try {
        if (scope.aborted || signal.aborted) return;
        const checked = checkFile(file);
        if ("problem" in checked) return change(key, { state: "failed", note: checked.problem });
        change(key, { state: "sending" });
        const { duplicate, document } = await uploadFile(workspaceId, file, checked.mediaType, signal, (share) => {
          if (!signal.aborted) change(key, { share, state: share < 1 ? "sending" : "checking" });
        });
        if (!signal.aborted) change(key, { state: "done", note: duplicate ? duplicateNote(document, canRetry) : "Uploaded" });
        if (!scope.aborted) void feed.current?.refresh();
      } catch (error) {
        if (!signal.aborted) change(key, { state: "failed", note: messageOf(error) });
      } finally {
        transfers.current.delete(key);
      }
    }));
  }

  function cancel(key: string) {
    const transfer = transfers.current.get(key);
    if (!transfer) return;
    transfer.abort();
    setUploads((all) => all.map((upload) => upload.key === key ? { ...upload, state: "cancelled" } : upload));
  }

  async function retry(id: string) {
    const signal = session.current?.signal;
    if (!signal || signal.aborted || retrying) return;
    setRetrying(id);
    setError(null);
    try {
      await api(`/api/documents/${id}/retry`, "POST", undefined, signal);
    } catch (error) {
      if (!signal.aborted) setError(messageOf(error));
    } finally {
      if (!signal.aborted) {
        setRetrying(null);
        void feed.current?.refresh();
      }
    }
  }

  if (problem === "gone") {
    return <p role="alert" className="pd-surface p-5">You can no longer open this client. Ask the practice if you think that&apos;s a mistake.</p>;
  }

  const summary = summarizeDocuments(documents);
  return (
    <div className="space-y-5 lg:space-y-6">
      <dl aria-label="Document totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard label="Total" value={summary.total} labelFirst />
        <MetricCard label="Ready" value={summary.ready} labelFirst tone="blue" />
        <MetricCard label="Processing" value={summary.processing} labelFirst tone="neutral" detail="Includes queued and waiting" />
        <MetricCard label="Failed" value={summary.failed} labelFirst tone="warning" />
      </dl>

      <section aria-labelledby="upload-heading" className="space-y-3">
        <UploadDropzone workspaceName={workspaceName} add={(files) => void add(files)} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {uploads.length > 0 && (
          <div className="pd-surface p-4 text-sm">
            {uploads.some(inProgress) && <p className="mb-2 text-[var(--pd-muted)]">Stay on this page until the uploads finish.</p>}
            <ul className="space-y-2" aria-live="polite">
              {uploads.map((upload) => (
                <li key={upload.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 max-w-full font-medium wrap-anywhere">{upload.name}</span>
                  {upload.state === "sending" && <progress value={upload.share} max={1} aria-label={`Uploading ${upload.name}`} className="h-2 w-28 accent-[var(--pd-graphic)]" />}
                  <span className={upload.state === "failed" ? "text-destructive" : "text-[var(--pd-muted)]"}>{uploadText(upload)}</span>
                  {(upload.state === "waiting" || upload.state === "sending") && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Cancel upload of ${upload.name}`} onClick={() => cancel(upload.key)}>
                      <X aria-hidden="true" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {problem === "stale" && <p role="status" className="text-sm text-[var(--pd-warning-text)]">Couldn&apos;t check for updates. What you see may be out of date.</p>}
      <DocumentsTable documents={documents} workspaceId={workspaceId} canRetry={canRetry} retrying={retrying} onRetry={(id) => void retry(id)} />
    </div>
  );
}

const noSubscription = () => () => {};

function UploadDropzone({ workspaceName, add }: { workspaceName: string; add: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  // The server-rendered page cannot upload until its script has loaded, so say so instead of looking ready.
  const interactive = useSyncExternalStore(noSubscription, () => true, () => false);

  function acceptDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (files.length) add(files);
  }

  return (
    <div
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={acceptDrop}
      className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--pd-radius-card)] border-2 border-dashed border-[var(--pd-graphic)] p-4 transition-colors sm:flex-nowrap sm:p-5 ${dragging ? "bg-[var(--pd-evidence)]" : "bg-[var(--pd-soft)]"}`}
    >
      <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--pd-soft-blue)] sm:size-13">
        <ArrowUp size={27} strokeWidth={2.4} />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 id="upload-heading" className="font-display text-base font-bold sm:text-lg">Drop documents here</h2>
        <p id="files-help" className="text-xs text-[var(--pd-muted)] sm:text-sm">
          {interactive ? `PDF, PNG or JPEG · Up to 10 MB and 60 pages per file · ${MAX_BATCH} at a time` : "Getting uploads ready…"}
        </p>
        <p className="text-xs text-[var(--pd-muted)]">Use shareable or synthetic documents only.</p>
      </div>
      <input
        ref={input} id="files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg"
        aria-label={`Add documents to ${workspaceName}`} aria-describedby="files-help" hidden
        onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) add(files); }}
      />
      <Button size="lg" className="min-h-10 px-4 max-[390px]:w-full" disabled={!interactive} aria-busy={!interactive}
        onClick={() => input.current?.click()}>Browse files</Button>
    </div>
  );
}

const inProgress = (upload: Upload) => upload.state === "waiting" || upload.state === "sending" || upload.state === "checking";

function uploadText({ state, note }: Upload) {
  if (state === "waiting") return "Waiting";
  if (state === "sending") return "Uploading";
  if (state === "checking") return "Checking the file";
  if (state === "cancelled") return "Cancelled";
  return note;
}

function duplicateNote(document: DocumentView, canRetry: boolean) {
  const name = `Already here as “${document.filename}”.`;
  if (document.status === "failed") return `${name} It failed before${canRetry ? "; use Retry in the list below." : ". Ask your accountant to retry it."}`;
  return `${name} Nothing was added.`;
}
