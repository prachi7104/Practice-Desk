import { requireUser } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { redeemInvite } from "@/lib/tenancy/mutations";
import { redeemInviteBody } from "@/lib/tenancy/schemas";

export const POST = route(async (request) => {
  const user = await requireUser();
  const { token } = await readJson(request, redeemInviteBody);
  return json(await redeemInvite(user.id, token));
});
