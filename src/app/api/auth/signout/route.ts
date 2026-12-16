import { json, route } from "@/lib/http/route";
import { createServerSupabase } from "@/lib/supabase/server";

export const POST = route(async () => {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  const response = json({ signedOut: true });
  // Drops pages the browser kept for the back button.
  response.headers.set("Clear-Site-Data", '"cache"');
  return response;
});
