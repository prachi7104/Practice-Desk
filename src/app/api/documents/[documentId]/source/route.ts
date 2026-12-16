import { requireDocument } from "@/lib/auth/guards";
import { createSourceLink } from "@/lib/documents/mutations";
import { route } from "@/lib/http/route";

/** Sends the browser to a short-lived link, so the app's own address is the only one worth sharing. */
export const GET = route<{ documentId: string }>(async (_request, params) => {
  const { userId, documentId } = await requireDocument(params.documentId);
  return new Response(null, {
    status: 302,
    headers: { Location: await createSourceLink(userId, documentId), "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
});
