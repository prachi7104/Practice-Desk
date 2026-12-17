import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AuthForm } from "@/components/app/auth-form";
import { InviteManager } from "@/components/app/invite-manager";
import { MembersTable } from "@/components/app/members-table";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const workspaces = [{ id: "visible", name: "Books" }, { id: "unassigned", name: "Payroll" }];

describe("Oxford Blue access controls", () => {
  const members = [
    { userId: "owner", name: "Tara Owner", email: "owner@example.test", role: "owner" as const, workspaceIds: [] },
    { userId: "accountant", name: "Ravi Ledger", email: "ledger@example.test", role: "accountant" as const, workspaceIds: ["visible"] },
  ];

  it("preserves manager-wide and assigned-workspace labels and restricts role editing to an owner", () => {
    const panel = (isOwner: boolean) => renderToStaticMarkup(createElement(MembersTable, { firmId: "practice", isOwner, members, workspaces }));
    const owner = panel(true);
    expect(owner).toContain("All workspaces");
    expect(owner).toMatch(/>Books<\/td>/);
    expect(owner).not.toMatch(/>Payroll<\/td>/);
    expect(owner).toContain('aria-label="Role for Ravi Ledger"');
    expect(owner).not.toContain('aria-label="Role for Tara Owner"');

    const admin = panel(false);
    expect(admin).not.toContain('aria-label="Role for Ravi Ledger"');
    expect(admin).toContain('aria-label="Manage client access for Ravi Ledger"');
  });

  it("omits Admin invitations for a manager without owner permission", () => {
    const panel = (isOwner: boolean) => renderToStaticMarkup(createElement(InviteManager, { firmId: "practice", isOwner, workspaces, invites: [] }));
    expect(panel(true)).toContain('<option value="admin">Admin</option>');
    expect(panel(false)).not.toContain('<option value="admin">Admin</option>');
  });

  it("keeps invite return routes and applies the password length restriction only during signup", () => {
    const signin = renderToStaticMarkup(createElement(AuthForm, { mode: "signin", toInvite: true }));
    const signup = renderToStaticMarkup(createElement(AuthForm, { mode: "signup", toInvite: true }));
    expect(signin).toContain('href="/signup?next=invite"');
    expect(signup).toContain('href="/signin?next=invite"');
    expect(signin).not.toContain('minLength="10"');
    expect(signup.toLowerCase()).toContain('minlength="10"');
  });
});
