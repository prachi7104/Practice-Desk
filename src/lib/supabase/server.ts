import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { cookieOptions, publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

/** Acts as the signed-in user, so row-level security applies. One per request, never shared. */
export const createServerSupabase = cache(async () => {
  const env = publicEnv();
  const store = await cookies();
  return createServerClient<Database>(env.supabaseUrl, env.supabasePublishableKey, {
    cookieOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll: (updates) => {
        try {
          for (const { name, value, options } of updates) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies; proxy.ts has already refreshed the session.
        }
      },
    },
  });
});
