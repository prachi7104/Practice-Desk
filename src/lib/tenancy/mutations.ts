import "server-only";
import { fromDatabase, notFound } from "@/lib/http/errors";
import type { Role } from "@/lib/auth/guards";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { hashInviteToken, newInviteToken } from "@/lib/invites/token";

// `actor` must come from requireUser(). Each database function re-checks that actor's role in the
// same transaction as the write, so a role change between guard and write cannot be exploited.

type Result<T> = { data: T | null; error: { code?: string; message?: string } | null };
const unwrap = <T>({ data, error }: Result<T>): T => {
  if (error) throw fromDatabase(error);
  return data as T;
};
type Grantable = Exclude<Role, "owner">;

export const createFirm = async (actor: string, name: string) =>
  ({ id: unwrap(await createAdminSupabase().rpc("create_firm", { p_actor: actor, p_name: name })) });

export const createWorkspace = async (actor: string, firmId: string, name: string) =>
  ({ id: unwrap(await createAdminSupabase().rpc("create_workspace", { p_actor: actor, p_firm: firmId, p_name: name })) });

export const assignMember = async (actor: string, workspaceId: string, userId: string) =>
  void unwrap(await createAdminSupabase().rpc("assign_workspace_member", { p_actor: actor, p_workspace: workspaceId, p_user: userId }));

export const unassignMember = async (actor: string, workspaceId: string, userId: string) =>
  void unwrap(await createAdminSupabase().rpc("unassign_workspace_member", { p_actor: actor, p_workspace: workspaceId, p_user: userId }));

export const setMemberRole = async (actor: string, firmId: string, userId: string, role: Grantable) =>
  void unwrap(await createAdminSupabase().rpc("set_member_role", { p_actor: actor, p_firm: firmId, p_user: userId, p_role: role }));

export async function createInvite(actor: string, firmId: string, role: Grantable, workspaceId: string | null) {
  const token = newInviteToken();
  const [row] = unwrap(
    await createAdminSupabase().rpc("create_invite", {
      p_actor: actor,
      p_firm: firmId,
      p_role: role,
      // The generated type omits null, which the function accepts for firm-wide invites.
      p_workspace: workspaceId as string,
      p_token_hash_hex: hashInviteToken(token),
    }),
  );
  if (!row) throw notFound();
  return { id: row.id, expiresAt: row.expires_at, token };
}

export const listInvites = async (actor: string, firmId: string) =>
  unwrap(await createAdminSupabase().rpc("list_invites", { p_actor: actor, p_firm: firmId }));

export const revokeInvite = async (actor: string, firmId: string, inviteId: string) =>
  void unwrap(await createAdminSupabase().rpc("revoke_invite", { p_actor: actor, p_firm: firmId, p_invite: inviteId }));

export async function redeemInvite(actor: string, token: string) {
  const [row] = unwrap(await createAdminSupabase().rpc("redeem_invite", { p_actor: actor, p_token_hash_hex: hashInviteToken(token) }));
  if (!row) throw notFound();
  return { firmId: row.firm_id, workspaceId: row.workspace_id as string | null, role: row.role };
}
