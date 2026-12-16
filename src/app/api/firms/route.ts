import { requireUser } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { createFirm } from "@/lib/tenancy/mutations";
import { listMyFirms } from "@/lib/tenancy/queries";
import { createFirmBody } from "@/lib/tenancy/schemas";

export const GET = route(async () => json({ firms: await listMyFirms() }));

export const POST = route(async (request) => {
  const user = await requireUser();
  const { name } = await readJson(request, createFirmBody);
  return json(await createFirm(user.id, name), 201);
});
