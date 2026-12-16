import { MANAGERS, requireRole, requireWorkspace } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { assignMember } from "@/lib/tenancy/mutations";
import { assignMemberBody } from "@/lib/tenancy/schemas";

export const POST = route<{ workspaceId: string }>(async (request, { workspaceId }) => {
  const { userId, workspace } = requireRole(await requireWorkspace(workspaceId), MANAGERS);
  const body = await readJson(request, assignMemberBody);
  await assignMember(userId, workspace.id, body.userId);
  return json({ workspaceId: workspace.id, userId: body.userId }, 201);
});
