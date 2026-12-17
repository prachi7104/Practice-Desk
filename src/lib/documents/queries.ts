import "server-only";
import { AppError, notFound } from "@/lib/http/errors";
import type { Extraction } from "@/lib/extraction/schema";
import { upgradeContent, type ExtractedPage } from "@/lib/processing/contract";
import { createServerSupabase } from "@/lib/supabase/server";
import { problemMessage, type DocumentView } from "./view";

// Reads run as the signed-in user. Call requireWorkspace or requireDocument first.

const COLUMNS = "id, filename, media_type, size_bytes, status, stage, failed_stage, error_code, error_page, attempts, next_attempt_at, page_count, pages_done, created_at, ready_at, doc_type, review_count, refreshing";
const unavailable = () => new AppError(503, "database_unavailable", "Try again in a moment.");

type Row = {
  id: string; filename: string; media_type: string; size_bytes: number; status: DocumentView["status"]; stage: DocumentView["stage"];
  failed_stage: DocumentView["failedStage"]; error_code: string | null; error_page: number | null; attempts: number;
  next_attempt_at: string | null; page_count: number | null; pages_done: number; created_at: string; ready_at: string | null;
  doc_type: string | null; review_count: number; refreshing: boolean;
};
const toView = (row: Row): DocumentView => ({
  id: row.id, filename: row.filename, mediaType: row.media_type, sizeBytes: row.size_bytes, status: row.status, stage: row.stage,
  failedStage: row.failed_stage, attempts: row.attempts, nextAttemptAt: row.next_attempt_at, pageCount: row.page_count,
  pagesDone: row.pages_done, createdAt: row.created_at, readyAt: row.ready_at,
  type: row.doc_type as DocumentView["type"], reviewCount: row.review_count, refreshing: row.refreshing,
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

/**
 * Which reading of a document is published. Everything below is read for exactly that one, so a document that
 * is replaced by a newer reading at the same moment is never shown as a mixture.
 */
export async function getGeneration(documentId: string) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("documents").select("index_generation").eq("id", documentId).maybeSingle();
  if (error) throw unavailable();
  return data?.index_generation ?? 0;
}

/** Null when the document was last read before fields existed, or is not Ready. */
export async function getExtraction(documentId: string, generation: number) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("extractions").select("data").eq("document_id", documentId).eq("generation", generation).maybeSingle();
  if (error) throw unavailable();
  return (data?.data ?? null) as unknown as Extraction | null;
}

export type PageView = Pick<ExtractedPage, "method" | "width" | "height" | "rotation"> & ReturnType<typeof upgradeContent> & { page: number };
type Reader = Awaited<ReturnType<typeof createServerSupabase>>;

/**
 * Row-level security returns pages only once the document is Ready. Code that reads pages after the request
 * has been answered, such as a streamed export, passes a client made while the request was still open.
 */
export async function getPage(documentId: string, generation: number, page: number, reader?: Reader): Promise<PageView | null> {
  const supabase = reader ?? (await createServerSupabase());
  const { data, error } = await supabase.from("document_pages").select("method, width, height, rotation, content")
    .eq("document_id", documentId).eq("generation", generation).eq("page_no", page).maybeSingle();
  if (error) throw unavailable();
  return data && { page, method: data.method as PageView["method"], width: data.width, height: data.height, rotation: data.rotation as PageView["rotation"], ...upgradeContent(data.content) };
}
