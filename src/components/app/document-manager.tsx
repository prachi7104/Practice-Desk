"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { describeStatus, type DocumentView } from "@/lib/documents/view";
import { api, messageOf } from "./api";
import { watchDocuments, type FeedProblem } from "./document-feed";
import { checkFile, MAX_BATCH, runBatch, uploadFile } from "./upload";

type Upload = { key: string; name: string; state: "waiting" | "sending" | "checking" | "done" | "failed"; share: number; note: string | null };

const BADGE = { ready: "default", failed: "destructive", queued: "outline", processing: "secondary" } as const;
const PICKER = "block w-full max-w-md cursor-pointer rounded-md border bg-background text-sm file:mr-3 file:border-0 file:bg-muted file:px-3 file:py-2 file:font-medium";

/** Mount with a key of the workspace id: switching clients then throws away everything held here. */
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

  useEffect(() => {
    const controller = (session.current = new AbortController());
    const watcher = (feed.current = watchDocuments({
      load: async (signal) => (await api<{ documents: DocumentView[] }>(`/api/workspaces/${workspaceId}/documents`, "GET", undefined, signal)).documents,
      show: setDocuments,
      report: setProblem,
      isHidden: () => document.hidden,
    }));
    const onVisible = () => { if (!document.hidden) void watcher.refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    void watcher.refresh(); // always once: after Back, `initial` can be an old copy of the page
    return () => {
      controller.abort(); // also cancels uploads still being sent
      watcher.stop();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [workspaceId]);

  async function add(files: File[]) {
    setError(null);
    if (files.length > MAX_BATCH) return setError(`Choose up to ${MAX_BATCH} files at a time.`);
    const { signal } = session.current!;
    const batch = files.map((file) => ({ file, key: crypto.randomUUID() }));
    const change = (key: string, patch: Partial<Upload>) => {
      if (!signal.aborted) setUploads((all) => all.map((upload) => (upload.key === key ? { ...upload, ...patch } : upload)));
    };
    setUploads((all) => [...batch.map(({ file, key }) => ({ key, name: file.name, state: "waiting" as const, share: 0, note: null })), ...all.filter(inProgress)]);

    await runBatch(batch.map(({ file, key }) => async () => {
      if (signal.aborted) return;
      const checked = checkFile(file);
      if ("problem" in checked) return change(key, { state: "failed", note: checked.problem });
      change(key, { state: "sending" });
      try {
        const { duplicate, document } = await uploadFile(workspaceId, file, checked.mediaType, signal, (share) => change(key, { share, state: share < 1 ? "sending" : "checking" }));
        change(key, { state: "done", note: duplicate ? duplicateNote(document, canRetry) : "Uploaded" });
        if (!signal.aborted) void feed.current?.refresh();
      } catch (error) {
        change(key, { state: "failed", note: messageOf(error) });
      }
    }));
  }

  async function retry(id: string) {
    setRetrying(id);
    setError(null);
    try {
      await api(`/api/documents/${id}/retry`, "POST");
    } catch (error) {
      setError(messageOf(error));
    }
    setRetrying(null);
    void feed.current?.refresh();
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <label htmlFor="files" className="font-medium">Add documents to {workspaceName}</label>
        <input
          id="files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg" aria-describedby="files-help" className={PICKER}
          onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) void add(files); }}
        />
        <p id="files-help" className="text-sm text-muted-foreground">
          PDF, PNG or JPEG. Up to 10 MB and 60 pages each, {MAX_BATCH} files at a time. Scans and photos take longer to read.
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {uploads.length > 0 && (
          <div className="rounded-lg border bg-background p-4 text-sm">
            {uploads.some(inProgress) && <p className="mb-2 text-muted-foreground">Stay on this page until the uploads finish.</p>}
            <ul className="space-y-2" aria-live="polite">
              {uploads.map((upload) => (
                <li key={upload.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 max-w-full break-all font-medium">{upload.name}</span>
                  {upload.state === "sending" && <progress value={upload.share} max={1} aria-label={`Uploading ${upload.name}`} className="h-2 w-32" />}
                  <span className={upload.state === "failed" ? "text-destructive" : "text-muted-foreground"}>{uploadText(upload)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Documents</h2>
        {problem === "stale" && <p role="alert" className="text-sm text-destructive">Couldn&apos;t check for updates. What you see may be out of date.</p>}
        {problem === "gone" ? (
          <p role="alert">You can no longer open this client. Ask the practice if you think that&apos;s a mistake.</p>
        ) : documents.length === 0 ? (
          <p className="text-muted-foreground">No documents yet. Choose files above to add the first ones.</p>
        ) : (
          <div className="rounded-lg border bg-background">
            <Table>
              <TableHeader><TableRow><TableHead>File</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
              <TableBody>
                {documents.map((document) => {
                  const { label, detail } = describeStatus(document);
                  return (
                    <TableRow key={document.id}>
                      <TableCell className="min-w-28 max-w-72 whitespace-normal align-top font-medium wrap-anywhere">
                        {document.status === "ready"
                          ? <Link href={`/w/${workspaceId}/documents/${document.id}`} className="underline-offset-4 hover:underline">{document.filename}</Link>
                          : document.filename}
                      </TableCell>
                      <TableCell className="whitespace-normal align-top">
                        <Badge variant={BADGE[document.status]}>{label}</Badge>
                        {document.status === "ready" && document.reviewCount > 0 && <Badge variant="outline" className="ml-2">{document.reviewCount} to check</Badge>}
                        {detail && <p className="mt-1 max-w-md text-muted-foreground">{detail}</p>}
                        {document.status === "processing" && document.pageCount !== null && (
                          <progress value={document.pagesDone} max={document.pageCount} aria-label={`Pages read in ${document.filename}`} className="mt-1 h-2 w-40" />
                        )}
                      </TableCell>
                      <TableCell className="space-x-4 text-right align-top">
                        {document.status === "failed" && canRetry && (
                          <Button variant="outline" size="sm" disabled={retrying !== null} onClick={() => void retry(document.id)} aria-label={`Retry ${document.filename}`}>Retry</Button>
                        )}
                        <a href={`/api/documents/${document.id}/source`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4" aria-label={`Open original of ${document.filename}`}>Open original</a>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}

const inProgress = (upload: Upload) => upload.state !== "done" && upload.state !== "failed";

function uploadText({ state, note }: Upload) {
  if (state === "waiting") return "Waiting";
  if (state === "sending") return "Uploading";
  if (state === "checking") return "Checking the file";
  return note;
}

function duplicateNote(document: DocumentView, canRetry: boolean) {
  const name = `Already here as “${document.filename}”.`;
  if (document.status === "failed") return `${name} It failed before${canRetry ? "; use Retry in the list below." : ". Ask your accountant to retry it."}`;
  return `${name} Nothing was added.`;
}
