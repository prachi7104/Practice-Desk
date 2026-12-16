import "server-only";
import { AppError } from "@/lib/http/errors";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { unwrap } from "@/lib/supabase/result";
import { BUCKET } from "@/lib/uploads/service";

export const retryDocument = async (actor: string, documentId: string) =>
  void unwrap(await createAdminSupabase().rpc("retry_document", { p_actor: actor, p_document: documentId }));

/** How long a link to an original file works. It keeps working that long even if access is removed. */
export const SOURCE_LINK_SECONDS = 60;

export async function createSourceLink(actor: string, documentId: string) {
  const db = createAdminSupabase();
  const path = unwrap(await db.rpc("get_document_source", { p_actor: actor, p_document: documentId }));
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, SOURCE_LINK_SECONDS);
  if (error) throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");
  return data.signedUrl;
}
