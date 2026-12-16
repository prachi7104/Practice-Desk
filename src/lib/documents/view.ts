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
};

const PROBLEMS: Record<string, string> = {
  pdf_damaged: "This PDF is damaged and can't be opened. Upload a fresh copy.",
  pdf_encrypted: "This PDF needs a password. Upload a copy without one.",
  too_many_pages: "This PDF has more than 60 pages. Split it and upload the parts.",
  vision_not_available: "This page is a scan or picture, and reading those isn't available yet. Nothing from this file is searchable.",
  unread_content: "This page has filled-in form fields, notes or unusual fonts whose text can't be read yet. Nothing from this file is searchable.",
  no_text: "No text was found in this file.",
  source_changed: "The stored file no longer matches what was uploaded, so it can't be trusted.",
  source_unavailable: "The original file couldn't be read from storage.",
  page_timeout: "A page took too long to read.",
  worker_lost: "Processing stopped unexpectedly.",
  database_unavailable: "The database didn't respond in time.",
  waited_too_long: "This file waited more than 24 hours without finishing.",
};

export const problemMessage = (code: string) => PROBLEMS[code] ?? "Something went wrong while processing this file.";
export const isActive = (document: DocumentView) => document.status === "queued" || document.status === "processing";

const FAILED_WHILE = { extraction: "reading the file", validation: "checking what was read", indexing: "making it searchable" } as const;
const pages = (count: number) => `${count} ${count === 1 ? "page" : "pages"}`;

/** One short label and, when there is something to explain, one sentence. */
export function describeStatus(document: DocumentView): { label: string; detail: string | null } {
  const { status, stage, problem, pageCount, pagesDone } = document;
  if (status === "ready") return { label: "Ready", detail: pageCount ? pages(pageCount) : null };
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
