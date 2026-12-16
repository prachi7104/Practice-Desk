import "server-only";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { cache } from "react";
import { z } from "zod";
import { AppError, forbidden, notFound, unauthenticated } from "@/lib/http/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

export type Role = Database["public"]["Enums"]["member_role"];
export type FirmAccess = { userId: string; firm: { id: string; name: string }; role: Role };
export type WorkspaceAccess = FirmAccess & { workspace: { id: string; name: string } };

export const MANAGERS: readonly Role[] = ["owner", "admin"];
const isUuid = (value: string) => z.uuid().safeParse(value).success;

/** Identity comes from the Auth server, not from the cookie's contents. */
export const requireUser = cache(async () => {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getUser();
  // An unreachable Auth server is an outage, not a signed-out user.
  if (isAuthRetryableFetchError(error) || (error?.status ?? 0) >= 500) {
    throw new AppError(503, "auth_unavailable", "Sign-in is temporarily unavailable.");
  }
  if (!data.user) throw unauthenticated();
  return { id: data.user.id, email: data.user.email ?? "" };
});

/** The caller's membership in a firm, or 404 whether the firm is missing or simply not theirs. */
export const requireFirm = cache(async (firmId: string): Promise<FirmAccess> => {
  const user = await requireUser();
  if (!isUuid(firmId)) throw notFound();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("firm_memberships")
    .select("role, firm:firms!inner(id, name)")
    .eq("firm_id", firmId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new AppError(503, "database_unavailable", "Try again in a moment.");
  if (!data) throw notFound();
  return { userId: user.id, firm: data.firm, role: data.role };
});

/** The firm is looked up from the workspace, never taken from the request. */
export const requireWorkspace = cache(async (workspaceId: string): Promise<WorkspaceAccess> => {
  await requireUser();
  if (!isUuid(workspaceId)) throw notFound();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("workspaces").select("id, name, firm_id").eq("id", workspaceId).maybeSingle();
  if (error) throw new AppError(503, "database_unavailable", "Try again in a moment.");
  if (!data) throw notFound();
  return { ...(await requireFirm(data.firm_id)), workspace: { id: data.id, name: data.name } };
});

/** Call after requireFirm or requireWorkspace: the caller already knows the resource exists. */
export function requireRole<T extends FirmAccess>(access: T, allowed: readonly Role[]): T {
  if (!allowed.includes(access.role)) throw forbidden();
  return access;
}
