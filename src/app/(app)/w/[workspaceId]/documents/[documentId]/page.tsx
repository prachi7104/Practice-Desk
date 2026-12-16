import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/app/app-header";
import { Badge } from "@/components/ui/badge";
import { requireDocument, requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { getDocument, getPages } from "@/lib/documents/queries";
import { describeStatus } from "@/lib/documents/view";
import { notFound as missing } from "@/lib/http/errors";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Document" };

const WARNINGS = { blank_page: "This page is blank.", image_not_read: "A picture on this page was not read.", signature_not_read: "A digital signature on this page was not read." };

export default async function DocumentPage({ params }: PageProps<"/w/[workspaceId]/documents/[documentId]">) {
  const ids = await params;
  const { firm, workspace, role, documentId } = await guardPage(async () => {
    const access = await requireDocument(ids.documentId);
    if (access.workspace.id !== ids.workspaceId) throw missing(); // the address must name the right client
    return access;
  });
  const [user, workspaces, document, pages] = await Promise.all([requireUser(), listWorkspaces(firm.id), getDocument(documentId), getPages(documentId)]);
  const { label, detail } = describeStatus(document);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} />
      <main key={document.id} className="mx-auto max-w-5xl space-y-6 px-6 py-10">
        <div className="space-y-2">
          <Link href={`/w/${workspace.id}`} className="text-sm underline underline-offset-4">All documents for {workspace.name}</Link>
          <h1 className="break-words text-2xl font-semibold">{document.filename}</h1>
          <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Badge variant="secondary">{label}</Badge>{detail}
            <a href={`/api/documents/${document.id}/source`} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4">Open original</a>
          </p>
        </div>
        {pages.map(({ page, lines, warnings }) => (
          <section key={page} id={`page-${page}`} aria-labelledby={`page-${page}-title`} className="rounded-lg border bg-background">
            <h2 id={`page-${page}-title`} className="border-b px-4 py-2 text-sm font-medium">Page {page} of {pages.length}</h2>
            {warnings.map((warning, index) => <p key={index} className="border-b bg-muted px-4 py-2 text-sm">{WARNINGS[warning.code]}</p>)}
            <pre className="overflow-x-auto whitespace-pre-wrap px-4 py-3 font-mono text-xs leading-relaxed">{lines.map((line) => line.text).join("\n")}</pre>
          </section>
        ))}
      </main>
    </>
  );
}
