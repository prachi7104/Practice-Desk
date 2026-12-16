import "server-only";
import { AppError, notFound } from "@/lib/http/errors";
import type { PageContent, PageWarning } from "@/lib/processing/contract";
import { createServerSupabase } from "@/lib/supabase/server";
import { problemMessage, type DocumentView } from "./view";

// Reads run as the signed-in user. Call requireWorkspace or requireDocument first.

const COLUMNS = "id, filename, media_type, size_bytes, status, stage, failed_stage, error_code, error_page, attempts, next_attempt_at, page_count, pages_done, created_at, ready_at";
const unavailable = () => new AppError(503, "database_unavailable", "Try again in a moment.");

type Row = {
  id: string; filename: string; media_type: string; size_bytes: number; status: DocumentView["status"]; stage: DocumentView["stage"];
  failed_stage: DocumentView["failedStage"]; error_code: string | null; error_page: number | null; attempts: number;
  next_attempt_at: string | null; page_count: number | null; pages_done: number; created_at: string; ready_at: string | null;
};
const toView = (row: Row): DocumentView => ({
  id: row.id, filename: row.filename, mediaType: row.media_type, sizeBytes: row.size_bytes, status: row.status, stage: row.stage,
  failedStage: row.failed_stage, attempts: row.attempts, nextAttemptAt: row.next_attempt_at, pageCount: row.page_count,
  pagesDone: row.pages_done, createdAt: row.created_at, readyAt: row.ready_at,
  problem: row.error_code ? { code: row.error_code, message: problemMessage(row.error_code), page: row.error_page } : null,
});

export async function listDocuments(workspaceId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("documents").select(COLUMNS).eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false }).order("id");
  if (error) throw unavailable();
  return data.map(toView);
}

export async function getDocument(documentId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("documents").select(COLUMNS).eq("id", documentId).maybeSingle();
  if (error) throw unavailable();
  if (!data) throw notFound();
  return toView(data);
}

/** Row-level security returns pages only once the document is Ready. */
export async function getPages(documentId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("document_pages").select("page_no, method, extractor, content, warnings")
    .eq("document_id", documentId).order("page_no");
  if (error) throw unavailable();
  return data.map((row) => ({
    page: row.page_no, method: row.method, extractor: row.extractor,
    lines: (row.content as unknown as PageContent).lines, warnings: row.warnings as unknown as PageWarning[],
  }));
}
