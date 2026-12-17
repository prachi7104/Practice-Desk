import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app/app-shell";
import { DocumentManager } from "@/components/app/document-manager";
import { WorkspaceSwitcher } from "@/components/app/workspace-switcher";
import { requireUser, requireWorkspace, STAFF } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listDocuments } from "@/lib/documents/queries";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Documents" };

export default async function WorkspacePage({ params }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;
  // Settle access before sending a loading state or any markup.
  const { firm, workspace, role } = await guardPage(() => requireWorkspace(workspaceId));
  const [user, workspaces] = await Promise.all([requireUser(), listWorkspaces(firm.id)]);
  return (
    <AppShell email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} active="documents">
      <main key={workspace.id} className="mx-auto w-full max-w-[100rem] min-w-0 space-y-5 px-4 py-5 sm:px-6 lg:space-y-6 lg:px-8 lg:py-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <nav aria-label="Breadcrumb" className="text-sm text-[var(--pd-muted)]">
            <Link href={`/firms/${firm.id}`} className="hover:underline">Clients</Link> / {workspace.name} / <span aria-current="page">Documents</span>
          </nav>
          <WorkspaceSwitcher workspaces={workspaces} activeId={workspace.id}
            className="min-h-10 max-w-full min-w-44 border-[var(--pd-border)] bg-[var(--pd-white)] px-3 text-[var(--pd-text)]" />
        </div>
        <header className="space-y-1">
          <h1 className="pd-title">Documents</h1>
          <p className="text-sm text-[var(--pd-muted)] sm:text-base">Manage and review client paperwork.</p>
        </header>
        <Suspense fallback={<p role="status" className="pd-surface p-5 text-sm text-[var(--pd-muted)]">Loading documents…</p>}>
          <Documents workspace={workspace} canRetry={STAFF.includes(role)} />
        </Suspense>
      </main>
    </AppShell>
  );
}

async function Documents({ workspace, canRetry }: { workspace: { id: string; name: string }; canRetry: boolean }) {
  const documents = await listDocuments(workspace.id);
  return <DocumentManager workspaceId={workspace.id} workspaceName={workspace.name} canRetry={canRetry} initial={documents} />;
}
