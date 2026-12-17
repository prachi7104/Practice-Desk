import type { Metadata } from "next";
import Link from "next/link";
import { Shield } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { InviteManager } from "@/components/app/invite-manager";
import { MembersTable } from "@/components/app/members-table";
import { MANAGERS, requireFirm, requireRole, requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listInvites } from "@/lib/tenancy/mutations";
import { listMembers, listWorkspaces } from "@/lib/tenancy/queries";
import "../../../../phase5-team.css";

export const metadata: Metadata = { title: "Team members" };

export default async function MembersPage({ params }: PageProps<"/firms/[firmId]/members">) {
  const { firmId } = await params;
  const { firm, role, userId } = await guardPage(async () => requireRole(await requireFirm(firmId), MANAGERS));
  const [user, workspaces, members, invites] = await Promise.all([
    requireUser(), listWorkspaces(firm.id), listMembers(firm.id), listInvites(userId, firm.id),
  ]);
  return (
    <AppShell active="team" email={user.email} firm={firm} role={role} workspaces={workspaces}>
      <main className="pd-team">
        <nav aria-label="Breadcrumb" className="pd-team-breadcrumb">
          <Link href={"/firms/" + firm.id}>{firm.name}</Link>
          <span aria-hidden>/</span>
          <span aria-current="page">Team members</span>
        </nav>
        <div className="pd-team-heading">
          <div>
            <h1 className="font-display">Your team</h1>
            <p>Manage practice roles and client access.</p>
          </div>
          <InviteManager key={firm.id} firmId={firm.id} isOwner={role === "owner"} workspaces={workspaces} invites={invites} />
        </div>
        <section aria-labelledby="team-privacy" className="pd-team-privacy">
          <span className="pd-team-shield"><Shield aria-hidden /></span>
          <div>
            <h2 id="team-privacy" className="font-display">Private by design.</h2>
            <p>Accountants and client users only access assigned workspaces. Owners and admins can access all workspaces.</p>
          </div>
        </section>
        <section aria-labelledby="practice-members" className="pd-team-members">
          <h2 id="practice-members" className="font-display">Practice members</h2>
          <MembersTable key={firm.id} firmId={firm.id} isOwner={role === "owner"} members={members} workspaces={workspaces} />
        </section>
      </main>
    </AppShell>
  );
}
