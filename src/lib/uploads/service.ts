import "server-only";
import { createHash } from "node:crypto";
import { AppError } from "@/lib/http/errors";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { firstRow, unwrap } from "@/lib/supabase/result";
import { isPlainText } from "@/lib/text";
import { detectMediaType, type MediaType } from "./file-type";

export const BUCKET = "documents";
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const REJECTIONS: Record<string, () => AppError> = {
  empty_file: () => new AppError(400, "empty_file", "This file is empty."),
  file_too_large: () => new AppError(413, "file_too_large", "Files can be up to 10 MB."),
  cancelled: () => new AppError(410, "upload_cancelled", "This upload was cancelled. Choose the file again."),
  unsupported_content: () => new AppError(415, "unsupported_content", "This isn't a PDF, PNG or JPEG, whatever its name says."),
};

function cleanFilename(filename: string) {
  const name = filename.trim().normalize("NFC");
  if (!name || name.length > 200) throw new AppError(400, "bad_filename", "Give the file a name of up to 200 characters.");
  if (/[/\\]/.test(name) || !isPlainText(name)) {
    throw new AppError(400, "bad_filename", "This file's name contains slashes or hidden characters. Rename it and try again.");
  }
  return name;
}

/** Reserves room and returns an address the browser can upload to once, for two hours. */
export async function initUpload(actor: string, workspaceId: string, file: { filename: string; mediaType: MediaType; size: number }) {
  const db = createAdminSupabase();
  const reserved = firstRow(await db.rpc("init_upload", {
    p_actor: actor, p_workspace: workspaceId, p_filename: cleanFilename(file.filename), p_media_type: file.mediaType, p_size: file.size,
  }));
  const signed = await db.storage.from(BUCKET).createSignedUploadUrl(reserved.path, { upsert: false });
  if (signed.error) {
    await db.rpc("abandon_upload", { p_actor: actor, p_upload: reserved.upload_id });
    throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");
  }
  return { uploadId: reserved.upload_id, uploadUrl: signed.data.signedUrl, expiresAt: reserved.expires_at };
}

type Finalized = { documentId: string; duplicate: boolean };

/**
 * Turns an uploaded object into a document. Everything recorded is worked out from the stored bytes,
 * and those exact bytes are saved to a new path, so the upload address can never change the document.
 *
 * Safe to repeat, also at the same time: the database stores the first outcome, and every call for the same
 * reservation gives that one. A call may look at the uploaded object after another has finished with it and
 * cleanup has replaced it. Whatever this call then makes of the object, the stored outcome wins.
 */
export async function finalizeUpload(actor: string, workspaceId: string, uploadId: string): Promise<Finalized> {
  const db = createAdminSupabase(30_000);
  const reservation = { p_actor: actor, p_workspace: workspaceId, p_upload: uploadId };
  /** The outcome already recorded, if there is one. */
  const recorded = async (): Promise<{ path: string; outcome: Finalized | null }> => {
    const upload = firstRow(await db.rpc("begin_finalize", reservation));
    if (upload.rejection) throw REJECTIONS[upload.rejection]!();
    return { path: upload.path, outcome: upload.document_id ? { documentId: upload.document_id, duplicate: upload.duplicate } : null };
  };
  const { path, outcome } = await recorded();
  if (outcome) return outcome;

  let problem: keyof typeof REJECTIONS | null = null;
  const bytes = await download(db, path);
  const mediaType = bytes && detectMediaType(bytes);
  if (!bytes) {
    const { outcome: meanwhile } = await recorded();
    if (meanwhile) return meanwhile;
    throw new AppError(409, "upload_missing", "The file hasn't arrived yet. Upload it, then try again.");
  }
  if (bytes.length === 0) problem = "empty_file";
  else if (bytes.length > MAX_FILE_BYTES) problem = "file_too_large";
  else if (!mediaType) problem = "unsupported_content";
  if (problem || !mediaType) {
    unwrap(await db.rpc("reject_upload", { ...reservation, p_reason: problem! })); // does nothing if an outcome is recorded
    const { outcome: meanwhile } = await recorded();
    if (meanwhile) return meanwhile;
    throw REJECTIONS[problem!]!();
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  /** A call that was refused because another one has just settled this upload reports what that one settled. */
  const settled = async <T>(result: { data: T[] | null; error: { code?: string; message?: string } | null }): Promise<{ row: T } | { outcome: Finalized }> => {
    if (result.error?.message === "upload_expired") {
      const { outcome: meanwhile } = await recorded();
      if (meanwhile) return { outcome: meanwhile };
    }
    return { row: firstRow(result) };
  };
  const stage = await settled(await db.rpc("stage_upload", { ...reservation, p_sha256_hex: sha256, p_size: bytes.length, p_media_type: mediaType }));
  if ("outcome" in stage) return stage.outcome;
  const staged = stage.row;
  if (staged.document_id) return (await recorded()).outcome ?? { documentId: staged.document_id, duplicate: true };
  const copied = await db.storage.from(BUCKET).upload(staged.path, bytes, { contentType: mediaType, upsert: false });
  // Calls repeated for one upload share a path, so "already there" means another call saved these same bytes.
  if (copied.error && statusOf(copied.error) !== 409) throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");

  const done = await settled(await db.rpc("finalize_upload", {
    ...reservation, p_path: staged.path, p_sha256_hex: sha256, p_size: bytes.length, p_media_type: mediaType,
  }));
  return "outcome" in done ? done.outcome : { documentId: done.row.document_id, duplicate: done.row.duplicate };
}

export async function cancelUpload(actor: string, workspaceId: string, uploadId: string) {
  unwrap(await createAdminSupabase().rpc("reject_upload", { p_actor: actor, p_workspace: workspaceId, p_upload: uploadId, p_reason: "cancelled" }));
}

/** Storage sometimes answers 400 and puts the real status in the body. */
const statusOf = (error: object) => {
  const { status, statusCode } = error as { status?: number; statusCode?: string };
  return Number(statusCode ?? status ?? 0);
};

async function download(db: ReturnType<typeof createAdminSupabase>, path: string): Promise<Buffer | null> {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (data) return Buffer.from(await data.arrayBuffer());
  const status = statusOf(error);
  if (status === 400 || status === 404) return null;
  throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");
}
