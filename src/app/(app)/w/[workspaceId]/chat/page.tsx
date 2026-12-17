import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/app/app-header";
import { WorkspaceChat } from "@/components/chat/workspace-chat";
import { requireUser, requireWorkspace } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listDocuments } from "@/lib/documents/queries";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Ask your documents" };

export default async function AskPage({ params }: PageProps<"/w/[workspaceId]/chat">) {
  const { workspaceId } = await params;
  const { firm, workspace, role, userId } = await guardPage(() => requireWorkspace(workspaceId));
  const [user, workspaces, documents] = await Promise.all([requireUser(), listWorkspaces(firm.id), listDocuments(workspace.id)]);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} />
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <Link href={`/w/${workspace.id}`} className="text-sm underline underline-offset-4">Back to documents</Link>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">Ask your documents</h1>
          <p className="text-sm text-muted-foreground">{firm.name} / {workspace.name}</p>
        </div>
        <WorkspaceChat key={`${workspace.id}:${userId}`} workspaceId={workspace.id}
          documents={documents.filter(({ status }) => status === "ready").map(({ id, filename }) => ({ id, filename }))} />
      </main>
    </>
  );
}
