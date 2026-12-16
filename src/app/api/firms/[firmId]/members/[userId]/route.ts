import { requireFirm, requireRole } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { setMemberRole } from "@/lib/tenancy/mutations";
import { setRoleBody } from "@/lib/tenancy/schemas";

export const PATCH = route<{ firmId: string; userId: string }>(async (request, { firmId, userId: target }) => {
  const { userId, firm } = requireRole(await requireFirm(firmId), ["owner"]);
  const { role } = await readJson(request, setRoleBody);
  await setMemberRole(userId, firm.id, target, role);
  return json({ userId: target, role });
});
