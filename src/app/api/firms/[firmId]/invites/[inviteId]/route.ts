import { MANAGERS, requireFirm, requireRole } from "@/lib/auth/guards";
import { json, route } from "@/lib/http/route";
import { revokeInvite } from "@/lib/tenancy/mutations";

export const DELETE = route<{ firmId: string; inviteId: string }>(async (_request, { firmId, inviteId }) => {
  const { userId, firm } = requireRole(await requireFirm(firmId), MANAGERS);
  await revokeInvite(userId, firm.id, inviteId);
  return json({ revoked: true });
});
