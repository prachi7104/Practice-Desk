import { requireDocument } from "@/lib/auth/guards";
import { drawPage } from "@/lib/documents/page-image";
import { getGeneration } from "@/lib/documents/queries";
import { notFound } from "@/lib/http/errors";
import { route } from "@/lib/http/route";

export const maxDuration = 60;

export const GET = route<{ documentId: string; page: string }>(async (request, params) => {
  const { userId, documentId } = await requireDocument(params.documentId);
  if (!/^[1-9]\d{0,3}$/.test(params.page)) throw notFound();
  const version = request.nextUrl.searchParams.get("v");
  const current = async () => version === null || version === String(await getGeneration(documentId));
  if (!(await current())) throw notFound();
  const image = await drawPage(userId, documentId, Number(params.page));
  if (!(await current())) throw notFound();
  return new Response(new Uint8Array(image), {
    // Kept for a few minutes by this person's browser only, so moving between fields does not draw it again.
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300", Vary: "Cookie" },
  });
});
