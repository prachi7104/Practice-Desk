import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import type { Database } from "./database.types";

/**
 * Privileged client. Its only use is calling the mutation functions, which take the actor's id and
 * re-check that actor's role. It has no table grants, so it cannot bypass them by accident.
 */
export function createAdminSupabase() {
  return createClient<Database>(publicEnv().supabaseUrl, serverEnv().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
