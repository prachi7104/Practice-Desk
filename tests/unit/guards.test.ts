import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/auth/guards";

// Row-level security is deliberately broken here: every workspace and document is visible to everyone.
// The guards must still refuse people who are not assigned.
const me = "11111111-1111-4111-8111-111111111111";
const workspace = { id: "22222222-2222-4222-8222-222222222222", name: "Meridian", firm_id: "33333333-3333-4333-8333-333333333333" };
const document = { id: "44444444-4444-4444-8444-444444444444", workspace_id: workspace.id };
const state = vi.hoisted(() => ({ role: null as string | null, assigned: false, filters: {} as Record<string, Record<string, unknown>> }));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: me, email: "a@b.example" } }, error: null }) },
    from(table: string) {
      const filters: Record<string, unknown> = (state.filters[table] = {});
      const rows: Record<string, unknown> = {
        workspaces: workspace,
        documents: document,
        firm_memberships: state.role && { role: state.role, firm: { id: workspace.firm_id, name: "Rao" } },
        workspace_memberships: state.assigned ? { workspace_id: workspace.id } : null,
      };
      const query = { select: () => query, eq: (column: string, value: unknown) => { filters[column] = value; return query; }, maybeSingle: async () => ({ data: rows[table] ?? null, error: null }) };
      return query;
    },
  }),
}));
const { requireDocument, requireWorkspace } = await import("@/lib/auth/guards");

describe.each([["requireWorkspace", () => requireWorkspace(workspace.id)], ["requireDocument", () => requireDocument(document.id)]] as const)("%s, with row-level security letting everything through", (_name, guard) => {
  beforeEach(() => Object.assign(state, { role: null, assigned: false, filters: {} }));

  it.each(["accountant", "client"] as Role[])("refuses an unassigned %s", async (role) => {
    state.role = role;
    await expect(guard()).rejects.toMatchObject({ status: 404 });
    expect(state.filters.workspace_memberships).toEqual({ firm_id: workspace.firm_id, workspace_id: workspace.id, user_id: me });
  });
  it("refuses someone outside the practice", async () => {
    await expect(guard()).rejects.toMatchObject({ status: 404 });
  });
  it.each(["accountant", "client"] as Role[])("admits an assigned %s", async (role) => {
    Object.assign(state, { role, assigned: true });
    await expect(guard()).resolves.toMatchObject({ role, workspace: { id: workspace.id } });
  });
  it.each(["owner", "admin"] as Role[])("admits an %s without an assignment", async (role) => {
    state.role = role;
    await expect(guard()).resolves.toMatchObject({ role });
  });
});
