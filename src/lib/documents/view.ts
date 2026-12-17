import type { DocumentType } from "@/lib/extraction/schema";
import type { Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];

/** A document as the API returns it and the screens show it. */
export type DocumentView = {
  id: string;
  filename: string;
  mediaType: string;
  sizeBytes: number;
  status: Enums["document_status"];
  stage: Enums["processing_stage"] | null;
  failedStage: Enums["processing_stage"] | null;
  /** Why it failed, or why it is waiting for an automatic retry. */
  problem: { code: string; message: string; page: number | null } | null;
  attempts: number;
  nextAttemptAt: string | null;
  pageCount: number | null;
  pagesDone: number;
  createdAt: string;
  readyAt: string | null;
  /** What kind of document it turned out to be. Null until it is Ready. */
  type: DocumentType | null;
  /** How many things a person should check. */
  reviewCount: number;
  /** Ready, and being read again. The previous reading stays in place until the new one is complete. */
  refreshing: boolean;
};

export const TYPE_NAMES: Record<DocumentType, string> = {
  invoice: "Invoice", credit_note: "Credit note", gst_registration: "GST registration", gst_register: "GST register",
  agreement: "Agreement", notice: "Notice", other: "Document",
};

const PROBLEMS: Record<string, string> = {
  pdf_damaged: "This PDF is damaged and can't be opened. Upload a fresh copy.",
  pdf_encrypted: "This PDF needs a password. Upload a copy without one.",
  too_many_pages: "This PDF has more than 60 pages. Split it and upload the parts.",
  image_damaged: "This picture is damaged and can't be opened. Upload a fresh copy.",
  image_too_large: "This picture has too many pixels to read. Save it at a lower resolution and upload it again.",
  output_too_large: "This file unpacks into more text than one document may hold. Split it and upload the parts.",
  firm_output_full: "This practice has used up its room for extracted text. Remove documents, then retry.",
  app_output_full: "Practice Desk has no room left for extracted text right now.",
  model_busy: "The service that reads scans is busy.",
  model_quota: "Today's allowance for reading scans is used up. It starts again at midnight Pacific time.",
  firm_quota: "This practice has used today's share of scan reading. It starts again at midnight Pacific time.",
  model_bad_response: "The service that reads scans gave an unusable answer.",
  model_gave_up: "This file needed too many attempts to read. Retry it tomorrow, or upload a clearer scan.",
  model_refused: "The service that reads scans declined to read this page.",
  model_not_configured: "Reading scans isn't set up correctly on the server.",
  reader_failed: "This page couldn't be read.",
  no_text: "No text was found in this file.",
  source_changed: "The stored file no longer matches what was uploaded, so it can't be trusted.",
  source_unavailable: "The original file couldn't be read from storage.",
  page_timeout: "A page took too long to read.",
  worker_lost: "Processing stopped unexpectedly.",
  database_unavailable: "The database didn't respond in time.",
  waited_too_long: "This file waited more than 24 hours without finishing.",
};

export const problemMessage = (code: string) => PROBLEMS[code] ?? "Something went wrong while processing this file.";
export const isActive = (document: DocumentView) => document.status === "queued" || document.status === "processing" || document.refreshing;

const FAILED_WHILE = { extraction: "reading the file", validation: "checking what was read", indexing: "making it searchable" } as const;
const pages = (count: number) => `${count} ${count === 1 ? "page" : "pages"}`;

/** One short label and, when there is something to explain, one sentence. */
export function describeStatus(document: DocumentView): { label: string; detail: string | null } {
  const { status, stage, problem, pageCount, pagesDone } = document;
  if (status === "ready") {
    const about = [document.type && TYPE_NAMES[document.type], pageCount && pages(pageCount)].filter(Boolean).join(", ");
    const again = document.refreshing ? "Being read again." : problem ? `Reading it again failed: ${problem.message}` : null;
    return { label: "Ready", detail: [about, again].filter(Boolean).join(". ") || null };
  }
  if (status === "failed") {
    const where = problem?.page ? ` Page ${problem.page}:` : "";
    return { label: "Failed", detail: `Stopped while ${FAILED_WHILE[document.failedStage ?? "extraction"]}.${where} ${problem?.message ?? ""}`.trim() };
  }
  if (status === "queued") {
    if (problem) return { label: "Queued", detail: `${problem.message} Trying again automatically.` };
    return { label: "Queued", detail: pagesDone > 0 ? `${pagesDone} of ${pages(pageCount ?? pagesDone)} read so far` : null };
  }
  if (stage === "validation") return { label: "Processing", detail: "Checking what was read" };
  if (stage === "indexing") return { label: "Processing", detail: "Making it searchable" };
  return { label: "Processing", detail: pageCount ? `${pagesDone} of ${pages(pageCount)} read` : "Opening the file" };
}
