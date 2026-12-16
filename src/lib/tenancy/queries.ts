import "server-only";
import { AppError } from "@/lib/http/errors";
import { requireUser } from "@/lib/auth/guards";
import { createServerSupabase } from "@/lib/supabase/server";

// Every read here runs as the signed-in user; row-level security decides which rows come back.

const must = <T>({ data, error }: { data: T | null; error: unknown }): T => {
  if (error || data === null) throw new AppError(503, "database_unavailable", "Try again in a moment.");
  return data;
};

export async function listMyFirms() {
  const user = await requireUser();
  const supabase = await createServerSupabase();
  const rows = must(
    await supabase.from("firm_memberships").select("role, firm:firms!inner(id, name)").eq("user_id", user.id).order("created_at"),
  );
  return rows.map(({ firm, role }) => ({ ...firm, role }));
}

export async function listWorkspaces(firmId: string) {
  const supabase = await createServerSupabase();
  return must(await supabase.from("workspaces").select("id, name").eq("firm_id", firmId).order("name"));
}

/** Managers see everyone in the firm; anyone else would see only themselves. */
export async function listMembers(firmId: string) {
  const supabase = await createServerSupabase();
  const [members, assignments] = await Promise.all([
    supabase.from("firm_memberships").select("role, profile:profiles!inner(id, display_name, email)").eq("firm_id", firmId).order("created_at"),
    supabase.from("workspace_memberships").select("user_id, workspace_id").eq("firm_id", firmId),
  ]);
  const assigned = must(assignments);
  return must(members).map(({ role, profile }) => ({
    userId: profile.id,
    name: profile.display_name,
    email: profile.email,
    role,
    workspaceIds: assigned.filter((row) => row.user_id === profile.id).map((row) => row.workspace_id),
  }));
}
