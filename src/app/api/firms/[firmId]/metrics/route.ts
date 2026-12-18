import { MANAGERS, requireFirm, requireRole } from "@/lib/auth/guards";
import { json, route } from "@/lib/http/route";
import { getPracticeMetrics } from "@/lib/metrics/queries";

type Params = { firmId: string };

/** Processing health for this practice only: counts and timings, for owners and admins. */
export const GET = route<Params>(async (_request, { firmId }) => {
  const { userId, firm } = requireRole(await requireFirm(firmId), MANAGERS);
  return json({ metrics: await getPracticeMetrics(userId, firm.id) });
});
