import { AppError } from "@/lib/http/errors";
import { json, route } from "@/lib/http/route";
import { createServerSupabase } from "@/lib/supabase/server";

export const POST = route(async () => {
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) throw new AppError(503, "signout_failed", "We couldn't sign you out. Try again.");
  const response = json({ signedOut: true });
  // Drops pages the browser kept for the back button.
  response.headers.set("Clear-Site-Data", '"cache"');
  return response;
});
