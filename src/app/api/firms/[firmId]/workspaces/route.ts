import { MANAGERS, requireFirm, requireRole } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { createWorkspace } from "@/lib/tenancy/mutations";
import { listWorkspaces } from "@/lib/tenancy/queries";
import { createWorkspaceBody } from "@/lib/tenancy/schemas";

type Params = { firmId: string };

export const GET = route<Params>(async (_request, { firmId }) => {
  const { firm } = await requireFirm(firmId);
  return json({ workspaces: await listWorkspaces(firm.id) });
});

export const POST = route<Params>(async (request, { firmId }) => {
  const { userId, firm } = requireRole(await requireFirm(firmId), MANAGERS);
  const { name } = await readJson(request, createWorkspaceBody);
  return json(await createWorkspace(userId, firm.id, name), 201);
});
