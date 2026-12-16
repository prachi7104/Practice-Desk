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

/**
 * Turns an uploaded object into a document. Everything recorded is worked out from the stored bytes,
 * and those exact bytes are saved to a new path, so the upload address can never change the document.
 * Safe to repeat: the same reservation always gives the same answer.
 */
export async function finalizeUpload(actor: string, workspaceId: string, uploadId: string) {
  const db = createAdminSupabase(30_000);
  const reservation = { p_actor: actor, p_workspace: workspaceId, p_upload: uploadId };
  const upload = firstRow(await db.rpc("begin_finalize", reservation));
  if (upload.rejection) throw REJECTIONS[upload.rejection]!();
  if (upload.document_id) return { documentId: upload.document_id, duplicate: upload.duplicate };

  const reject = async (reason: keyof typeof REJECTIONS) => {
    unwrap(await db.rpc("reject_upload", { ...reservation, p_reason: reason }));
    return REJECTIONS[reason]!();
  };
  const bytes = await download(db, upload.path);
  if (bytes.length === 0) throw await reject("empty_file");
  if (bytes.length > MAX_FILE_BYTES) throw await reject("file_too_large");
  const mediaType = detectMediaType(bytes);
  if (!mediaType) throw await reject("unsupported_content");
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  const staged = firstRow(await db.rpc("stage_upload", { ...reservation, p_sha256_hex: sha256, p_size: bytes.length }));
  if (staged.document_id) return { documentId: staged.document_id, duplicate: true };
  const copied = await db.storage.from(BUCKET).upload(staged.path, bytes, { contentType: mediaType, upsert: false });
  if (copied.error) throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");

  const done = firstRow(await db.rpc("finalize_upload", {
    ...reservation, p_path: staged.path, p_sha256_hex: sha256, p_size: bytes.length, p_media_type: mediaType,
  }));
  return { documentId: done.document_id, duplicate: done.duplicate };
}

async function download(db: ReturnType<typeof createAdminSupabase>, path: string) {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (data) return Buffer.from(await data.arrayBuffer());
  const status = Number((error as { status?: number; statusCode?: string }).status ?? 0);
  if (status === 400 || status === 404) throw new AppError(409, "upload_missing", "The file hasn't arrived yet. Upload it, then try again.");
  throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");
}
