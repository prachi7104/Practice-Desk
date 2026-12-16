import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import type { Database } from "./database.types";

/**
 * Privileged client, for calling the mutation functions and for Storage. The functions take the
 * actor's id and re-check that actor's role. It has no table grants, so it cannot bypass them by
 * accident. Every request is given a time limit, so one stuck call cannot hold up the caller.
 */
export function createAdminSupabase(timeoutMs = 15_000) {
  return createClient<Database>(publicEnv().supabaseUrl, serverEnv().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        const limit = AbortSignal.timeout(timeoutMs);
        return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
      },
    },
  });
}
