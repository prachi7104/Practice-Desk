import type { Metadata } from "next";
import { RedeemInvite } from "@/components/app/redeem-invite";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Accept an invite" };

export default async function InvitePage() {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  return <RedeemInvite signedInAs={data.user?.email ?? null} />;
}
