import { z } from "zod";

const schema = z.object({
  supabaseUrl: z.url(),
  supabasePublishableKey: z.string().min(20),
});

/** Session cookies travel over HTTPS only, except in local development. */
export const cookieOptions = { secure: process.env.NODE_ENV === "production" };

/** Public configuration. Next.js inlines these two names into browser bundles. */
export function publicEnv() {
  const parsed = schema.safeParse({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  if (!parsed.success) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see .env.example)");
  }
  return parsed.data;
}
