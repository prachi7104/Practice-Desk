import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/app/app-header";
import { DocumentManager } from "@/components/app/document-manager";
import { requireUser, requireWorkspace, STAFF } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listDocuments } from "@/lib/documents/queries";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Documents" };

export default async function WorkspacePage({ params }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  // Access is settled before anything is sent. A loading.tsx here would start a 200 response first.
  const { firm, workspace, role } = await guardPage(() => requireWorkspace(workspaceId));
  const [user, workspaces] = await Promise.all([requireUser(), listWorkspaces(firm.id)]);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} />
      {/* Keyed by workspace, so switching clients discards every piece of client-side state below. */}
      <main key={workspace.id} className="mx-auto max-w-5xl space-y-8 px-6 py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-2xl font-semibold">{workspace.name}</h1>
          <Link href={`/w/${workspace.id}/chat`} className="text-sm font-medium underline underline-offset-4">Ask your documents</Link>
        </div>
        <Suspense fallback={<p role="status" className="text-muted-foreground">Loading documents…</p>}>
          <Documents workspace={workspace} canRetry={STAFF.includes(role)} />
        </Suspense>
      </main>
    </>
  );
}

async function Documents({ workspace, canRetry }: { workspace: { id: string; name: string }; canRetry: boolean }) {
  const documents = await listDocuments(workspace.id);
  return <DocumentManager workspaceId={workspace.id} workspaceName={workspace.name} canRetry={canRetry} initial={documents} />;
}
