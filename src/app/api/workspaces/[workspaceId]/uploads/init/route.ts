import { requireWorkspace } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { initUpload } from "@/lib/uploads/service";
import { initUploadBody } from "@/lib/uploads/schemas";

export const POST = route<{ workspaceId: string }>(async (request, { workspaceId }) => {
  const { userId, workspace } = await requireWorkspace(workspaceId);
  return json(await initUpload(userId, workspace.id, await readJson(request, initUploadBody)), 201);
});
