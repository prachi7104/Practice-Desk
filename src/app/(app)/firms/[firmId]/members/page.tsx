import type { Metadata } from "next";
import { AppHeader } from "@/components/app/app-header";
import { InviteManager } from "@/components/app/invite-manager";
import { MembersTable } from "@/components/app/members-table";
import { MANAGERS, requireFirm, requireRole, requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listInvites } from "@/lib/tenancy/mutations";
import { listMembers, listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "People" };

export default async function MembersPage({ params }: PageProps<"/firms/[firmId]/members">) {
  const { firmId } = await params;
  const { firm, role, userId } = await guardPage(async () => requireRole(await requireFirm(firmId), MANAGERS));
  const [user, workspaces, members, invites] = await Promise.all([
    requireUser(), listWorkspaces(firm.id), listMembers(firm.id), listInvites(userId, firm.id),
  ]);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} />
      <main className="mx-auto max-w-4xl space-y-10 px-6 py-10">
        <section className="space-y-4">
          <h1 className="text-2xl font-semibold">People</h1>
          <MembersTable firmId={firm.id} isOwner={role === "owner"} members={members} workspaces={workspaces} />
        </section>
        <InviteManager firmId={firm.id} isOwner={role === "owner"} workspaces={workspaces} invites={invites} />
      </main>
    </>
  );
}
