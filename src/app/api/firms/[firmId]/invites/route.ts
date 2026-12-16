import { MANAGERS, requireFirm, requireRole } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { createInvite, listInvites } from "@/lib/tenancy/mutations";
import { createInviteBody } from "@/lib/tenancy/schemas";

type Params = { firmId: string };

export const GET = route<Params>(async (_request, { firmId }) => {
  const { userId, firm } = requireRole(await requireFirm(firmId), MANAGERS);
  return json({ invites: await listInvites(userId, firm.id) });
});

export const POST = route<Params>(async (request, { firmId }) => {
  const { userId, firm } = requireRole(await requireFirm(firmId), MANAGERS);
  const { role, workspaceId } = await readJson(request, createInviteBody);
  const invite = await createInvite(userId, firm.id, role, workspaceId);
  // The token sits after `#`, which browsers never send to a server, log or include in a referrer.
  return json({ id: invite.id, expiresAt: invite.expiresAt, path: `/invite#${invite.token}` }, 201);
});
