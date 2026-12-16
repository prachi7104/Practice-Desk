import { MANAGERS, requireRole, requireWorkspace } from "@/lib/auth/guards";
import { json, route } from "@/lib/http/route";
import { unassignMember } from "@/lib/tenancy/mutations";

export const DELETE = route<{ workspaceId: string; userId: string }>(async (_request, { workspaceId, userId: target }) => {
  const { userId, workspace } = requireRole(await requireWorkspace(workspaceId), MANAGERS);
  await unassignMember(userId, workspace.id, target);
  return json({ removed: true });
});
