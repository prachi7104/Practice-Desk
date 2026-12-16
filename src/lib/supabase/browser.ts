import { createBrowserClient } from "@supabase/ssr";
import { cookieOptions, publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

/** Browser client. Holds only public credentials; used for signing up and signing in. */
export function createBrowserSupabase() {
  const env = publicEnv();
  return createBrowserClient<Database>(env.supabaseUrl, env.supabasePublishableKey, { cookieOptions });
}
