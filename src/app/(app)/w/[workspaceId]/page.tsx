import type { Metadata } from "next";
import { AppHeader } from "@/components/app/app-header";
import { requireUser, requireWorkspace } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Client workspace" };

export default async function WorkspacePage({ params }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  const { firm, workspace, role } = await guardPage(() => requireWorkspace(workspaceId));
  const [user, workspaces] = await Promise.all([requireUser(), listWorkspaces(firm.id)]);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} />
      {/* Keyed by workspace, so switching clients discards every piece of client-side state below. */}
      <main key={workspace.id} className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-2xl font-semibold">{workspace.name}</h1>
        <p className="mt-2 text-muted-foreground">Document upload arrives in the next phase.</p>
      </main>
    </>
  );
}
