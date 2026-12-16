import { requireDocument } from "@/lib/auth/guards";
import { getDocument, getPages } from "@/lib/documents/queries";
import { json, route } from "@/lib/http/route";

export const GET = route<{ documentId: string }>(async (_request, params) => {
  const { documentId, workspace } = await requireDocument(params.documentId);
  const [document, pages] = await Promise.all([getDocument(documentId), getPages(documentId)]);
  return json({ workspaceId: workspace.id, document, pages });
});
