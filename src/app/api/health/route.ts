import { json } from "@/lib/http/route";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const NOBODY = "00000000-0000-0000-0000-000000000000";

// The commit the build came from (12 hex characters, or "unknown"). It identifies code, not a secret.
const build = process.env.BUILD_COMMIT ?? "unknown";

/** Proves the server can reach the database: a lookup for nobody must be refused by our own code. */
export async function GET() {
  try {
    const { error } = await createAdminSupabase().rpc("list_invites", { p_actor: NOBODY, p_firm: NOBODY });
    const ok = error?.code === "PD404";
    return json({ ok, database: ok ? "reachable" : "unexpected", build }, ok ? 200 : 503);
  } catch {
    return json({ ok: false, database: "unreachable", build }, 503);
  }
}
