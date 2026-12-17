import { requireDocument } from "@/lib/auth/guards";
import { getDocument } from "@/lib/documents/queries";
import { json, route } from "@/lib/http/route";

/** Its state. What was read from it is at ./export, which can be far larger than one response may be. */
export const GET = route<{ documentId: string }>(async (_request, params) => {
  const { documentId, workspace } = await requireDocument(params.documentId);
  return json({ workspaceId: workspace.id, document: await getDocument(documentId) });
});
