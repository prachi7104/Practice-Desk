import type { Metadata } from "next";
import { AppShell } from "@/components/app/app-shell";
import { WorkspaceChat } from "@/components/chat/workspace-chat";
import { requireUser, requireWorkspace } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listDocuments } from "@/lib/documents/queries";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Ask Practice Desk" };

export default async function AskPage({ params }: PageProps<"/w/[workspaceId]/chat">) {
  const { workspaceId } = await params;
  const { firm, workspace, role, userId } = await guardPage(() => requireWorkspace(workspaceId));
  const [user, workspaces, documents] = await Promise.all([requireUser(), listWorkspaces(firm.id), listDocuments(workspace.id)]);
  return (
    <AppShell email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} variant="context" active="chat">
      <main className="mx-auto max-w-[108rem] px-3 py-4 sm:px-6 sm:py-6">
        <WorkspaceChat key={workspace.id + ":" + userId} workspaceId={workspace.id} workspaceName={workspace.name}
          documents={documents.filter(({ status }) => status === "ready").map(({ id, filename }) => ({ id, filename }))} />
      </main>
    </AppShell>
  );
}
