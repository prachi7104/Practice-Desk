import type { DocumentView } from "./view";

export type DocumentSummary = ReturnType<typeof summarizeDocuments>;

/** The lifecycle buckets partition the total. Review flags can overlap any bucket. */
export function summarizeDocuments(documents: ReadonlyArray<Pick<DocumentView, "status" | "reviewCount">>) {
  let ready = 0;
  let processing = 0;
  let failed = 0;
  let review = 0;
  for (const document of documents) {
    if (document.status === "ready") ready += 1;
    else if (document.status === "failed") failed += 1;
    else processing += 1;
    if (document.reviewCount > 0) review += 1;
  }
  const total = documents.length;
  return { total, ready, processing, failed, review, readyPercent: total ? Math.round((ready / total) * 100) : 0 };
}

export type DocumentFilter = "all" | "ready" | "queued" | "waiting" | "processing" | "failed" | "review";

export function statusForList(document: Pick<DocumentView, "status" | "problem">) {
  return document.status === "queued" && document.problem ? "waiting" : document.status;
}

export function filterDocuments(documents: DocumentView[], search: string, filter: DocumentFilter) {
  const term = search.trim().toLocaleLowerCase();
  return documents.filter((document) => {
    if (!document.filename.toLocaleLowerCase().includes(term)) return false;
    if (filter === "all") return true;
    if (filter === "review") return document.reviewCount > 0;
    return statusForList(document) === filter;
  });
}
