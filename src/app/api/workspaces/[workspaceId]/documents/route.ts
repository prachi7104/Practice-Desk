import { requireWorkspace } from "@/lib/auth/guards";
import { listDocuments } from "@/lib/documents/queries";
import { json, route } from "@/lib/http/route";

export const GET = route<{ workspaceId: string }>(async (_request, { workspaceId }) => {
  const { workspace } = await requireWorkspace(workspaceId);
  return json({ workspaceId: workspace.id, documents: await listDocuments(workspace.id) });
});
