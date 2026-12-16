import { MANAGERS, requireFirm, requireRole } from "@/lib/auth/guards";
import { json, route } from "@/lib/http/route";
import { listMembers } from "@/lib/tenancy/queries";

export const GET = route<{ firmId: string }>(async (_request, { firmId }) => {
  const { firm } = requireRole(await requireFirm(firmId), MANAGERS);
  return json({ members: await listMembers(firm.id) });
});
