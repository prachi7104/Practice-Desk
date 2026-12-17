"use client";

import { ArrowUpRight, ChevronDown, Ellipsis, FileText, Search, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { filterDocuments, statusForList, type DocumentFilter } from "@/lib/documents/summary";
import { describeStatus, type DocumentView } from "@/lib/documents/view";

const STATUS = {
  ready: { name: "Ready", tone: "bg-[var(--pd-soft-blue)]" },
  processing: { name: "Processing", tone: "bg-[var(--pd-neutral)]" },
  queued: { name: "Queued", tone: "bg-[var(--pd-soft)]" },
  waiting: { name: "Waiting", tone: "bg-[var(--pd-warning-soft)] text-[var(--pd-warning-text)]" },
  failed: { name: "Failed", tone: "bg-[var(--pd-warning)]" },
};

export function DocumentsTable({ documents, workspaceId, canRetry, retrying, onRetry }: {
  documents: DocumentView[]; workspaceId: string; canRetry: boolean; retrying: string | null; onRetry: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DocumentFilter>("all");
  const filtered = filterDocuments(documents, search, status);

  return (
    <section aria-labelledby="documents-heading" className="pd-surface min-w-0 space-y-3 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <h2 id="documents-heading" className="font-display text-base font-bold sm:text-lg">All documents</h2>
        <div className="flex w-full min-w-0 flex-wrap gap-2 sm:w-auto">
          <label className="relative min-w-28 flex-1">
            <span className="sr-only">Search files</span>
            <Search aria-hidden="true" size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--pd-muted)]" />
            <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search files"
              className="min-h-9 border-transparent bg-[var(--pd-canvas)] pl-8 sm:w-44" />
          </label>
          <label className="relative min-w-26">
            <span className="sr-only">Filter documents by status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value as DocumentFilter)}
              className="pd-control min-h-9 max-w-full appearance-none rounded-[var(--pd-radius-input)] border border-transparent bg-[var(--pd-canvas)] pr-7 pl-2.5 text-sm text-[var(--pd-text)]">
              <option value="all">Status</option>
              {Object.entries(STATUS).map(([key, { name }]) => <option key={key} value={key}>{name}</option>)}
              <option value="review">Needs review</option>
            </select>
            <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[var(--pd-muted)]" />
          </label>
        </div>
      </div>
      {filtered.length === 0 ? (
        <p role="status" className="px-2 py-8 text-center text-sm text-[var(--pd-muted)]">
          {documents.length ? "No documents match these filters." : "No documents yet. Choose files above to add the first ones."}
        </p>
      ) : (
        <Table aria-labelledby="documents-heading" className="min-w-[38rem]">
          <TableHeader>
            <TableRow className="border-0 bg-[var(--pd-canvas)] hover:bg-[var(--pd-canvas)]">
              <TableHead scope="col" className="w-[43%] rounded-l-[var(--pd-radius-input)] pl-3 text-[var(--pd-muted)]">File name</TableHead>
              <TableHead scope="col" className="w-[24%] text-[var(--pd-muted)]">Status</TableHead>
              <TableHead scope="col" className="w-[9%] text-[var(--pd-muted)]">Pages</TableHead>
              <TableHead scope="col" className="w-[16%] text-[var(--pd-muted)]">Review</TableHead>
              <TableHead scope="col" className="rounded-r-[var(--pd-radius-input)]"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((document) => (
              <DocumentRow key={document.id} document={document} workspaceId={workspaceId} canRetry={canRetry} retrying={retrying} onRetry={onRetry} />
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

function DocumentRow({ document, workspaceId, canRetry, retrying, onRetry }: {
  document: DocumentView; workspaceId: string; canRetry: boolean; retrying: string | null; onRetry: (id: string) => void;
}) {
  const { detail } = describeStatus(document);
  const status = STATUS[statusForList(document)];
  const inspector = `/w/${workspaceId}/documents/${document.id}`;
  const hasProblem = document.status !== "ready" || document.refreshing || document.problem !== null;

  return (
    <TableRow className="border-[var(--pd-border)]">
      <TableCell className="max-w-56 whitespace-normal sm:max-w-80">
        <span className="flex items-center gap-2.5">
          <FileText size={17} aria-hidden="true" className="shrink-0 text-[var(--pd-graphic)]" />
          {document.status === "ready"
            ? <Link href={inspector} className="font-medium wrap-anywhere underline-offset-4 hover:underline">{document.filename}</Link>
            : <span className="font-medium wrap-anywhere">{document.filename}</span>}
        </span>
      </TableCell>
      <TableCell className="max-w-48 whitespace-normal">
        <span className={`inline-flex min-w-22 justify-center rounded-[var(--pd-radius-pill)] px-2.5 py-1 text-xs font-medium ${status.tone}`}>
          {status.name}
        </span>
        {hasProblem && detail && <p className="mt-1 text-xs leading-4 text-[var(--pd-muted)]">{detail}</p>}
        {document.status === "processing" && document.pageCount !== null && (
          <progress value={document.pagesDone} max={document.pageCount} aria-label={`Pages read in ${document.filename}`} className="mt-1 h-1.5 w-24 max-w-full accent-[var(--pd-graphic)]" />
        )}
      </TableCell>
      <TableCell className="text-[var(--pd-muted)] tabular-nums">
        {document.pageCount === null ? "—" : document.status === "ready" ? document.pageCount : `${document.pagesDone} / ${document.pageCount}`}
      </TableCell>
      <TableCell className="text-[var(--pd-muted)]">
        {document.reviewCount > 0
          ? <Link href={inspector} className="inline-flex items-center gap-1 text-[var(--pd-warning-text)] underline-offset-4 hover:underline">
              <TriangleAlert aria-hidden="true" size={14} /> {document.reviewCount} {document.reviewCount === 1 ? "warning" : "warnings"}
            </Link>
          : "—"}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1.5">
          {document.status === "failed" && canRetry && (
            <Button variant="outline" size="sm" disabled={retrying !== null} onClick={() => onRetry(document.id)} aria-label={`Retry ${document.filename}`}>
              {retrying === document.id ? "Retrying…" : "Retry"}
            </Button>
          )}
          <details className="group">
            <summary aria-label={`Actions for ${document.filename}`}
              className="grid size-8 cursor-pointer list-none place-items-center rounded-[var(--pd-radius-input)] text-[var(--pd-muted)] hover:bg-[var(--pd-soft-blue)] [&::-webkit-details-marker]:hidden">
              <Ellipsis aria-hidden="true" size={19} />
            </summary>
            <a href={`/api/documents/${document.id}/source`} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 pt-1 text-xs underline underline-offset-4" aria-label={`Open original of ${document.filename}`}>
              Open original <ArrowUpRight aria-hidden="true" size={13} />
            </a>
          </details>
        </div>
      </TableCell>
    </TableRow>
  );
}
