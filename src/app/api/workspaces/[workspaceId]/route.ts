import { requireWorkspace } from "@/lib/auth/guards";
import { json, route } from "@/lib/http/route";

export const GET = route<{ workspaceId: string }>(async (_request, { workspaceId }) => {
  const { workspace, firm, role } = await requireWorkspace(workspaceId);
  return json({ workspace, firm, role });
});
