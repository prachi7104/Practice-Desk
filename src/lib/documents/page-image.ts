import "server-only";
import { AppError, notFound } from "@/lib/http/errors";
import { decode, shrink, turn, type Picture, type Turn } from "@/lib/processing/image";
import { openPdf } from "@/lib/processing/pdf";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { firstRow } from "@/lib/supabase/result";
import { BUCKET } from "@/lib/uploads/service";

const EDGE = 1600;

/**
 * Draws one page the way up it was read, so the places recorded for its text line up. It is drawn from the
 * original on each request and never stored, which leaves no second copy of a client's document to protect.
 */
export async function drawPage(actor: string, documentId: string, page: number): Promise<Buffer> {
  const db = createAdminSupabase(30_000);
  const source = firstRow(await db.rpc("get_page_source", { p_actor: actor, p_document: documentId, p_page: page }));
  const { data, error } = await db.storage.from(BUCKET).download(source.path);
  if (error) throw new AppError(503, "storage_unavailable", "File storage isn't responding. Try again in a moment.");
  const bytes = new Uint8Array(await data.arrayBuffer());
  let picture: Picture;
  try {
    picture = source.media_type === "application/pdf" ? await drawPdfPage(bytes, page) : await decode(bytes);
  } catch {
    throw notFound(); // a damaged file has no pages to show
  }
  return shrink(turn(picture, source.rotation as Turn), EDGE).encode("jpeg", 82);
}

async function drawPdfPage(bytes: Uint8Array, page: number) {
  const pdf = await openPdf(bytes, Infinity);
  try {
    return await pdf.draw(page, EDGE);
  } finally {
    await pdf.close();
  }
}
