import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/app/app-header";
import { ReadAgain } from "@/components/app/read-again";
import { Fields, Rows, Warnings } from "@/components/inspector/fields";
import { Original } from "@/components/inspector/original";
import { Transcription } from "@/components/inspector/transcription";
import { Badge } from "@/components/ui/badge";
import { requireDocument, requireUser, STAFF } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { readView } from "@/lib/documents/place";
import { getDocument, getExtraction, getGeneration, getPage } from "@/lib/documents/queries";
import { describeStatus } from "@/lib/documents/view";
import { notFound as missing } from "@/lib/http/errors";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params, searchParams }: PageProps<"/w/[workspaceId]/documents/[documentId]">) {
  const ids = await params;
  const { firm, workspace, role, documentId } = await guardPage(async () => {
    const access = await requireDocument(ids.documentId);
    if (access.workspace.id !== ids.workspaceId) throw missing(); // the address must name the right client
    return access;
  });
  const [user, workspaces, document, generation] = await Promise.all([requireUser(), listWorkspaces(firm.id), getDocument(documentId), getGeneration(documentId)]);
  const query = await searchParams;
  if (query.generation !== undefined && (generation < 1 || query.generation !== String(generation))) {
    return (
      <>
        <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} />
        <main className="mx-auto max-w-5xl space-y-4 px-6 py-8">
          <h1 className="text-2xl font-semibold">Citation superseded</h1>
          <p>The document has a newer reading or is no longer available. Ask again for a citation to current evidence.</p>
          <Link href={`/w/${workspace.id}/chat`} className="underline underline-offset-4">Return to chat</Link>
        </main>
      </>
    );
  }
  const extraction = await getExtraction(documentId, generation);
  const view = readView(query, document.pageCount ?? 1, extraction?.register?.rows.length ?? extraction?.invoice?.items.length ?? 0);
  const page = await getPage(documentId, generation, view.page);
  const { label, detail } = describeStatus(document);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} workspace={workspace} />
      <main key={document.id} className="mx-auto max-w-[96rem] space-y-6 px-6 py-8">
        <div className="space-y-2">
          <Link href={`/w/${workspace.id}`} className="text-sm underline underline-offset-4">All documents for {workspace.name}</Link>
          <h1 className="text-2xl font-semibold wrap-anywhere">{document.filename}</h1>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Badge variant="secondary">{label}</Badge>{detail}
            <a href={`/api/documents/${document.id}/source`} target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4">Open original</a>
            {document.status === "ready" && <a href={`/api/documents/${document.id}/export`} download className="text-foreground underline underline-offset-4">Download as JSON</a>}
            {document.status === "ready" && !document.refreshing && STAFF.includes(role) && <ReadAgain documentId={document.id} />}
          </div>
        </div>
        {page ? (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <Original documentId={document.id} filename={document.filename} page={page} pageCount={document.pageCount ?? 1} view={view} generation={generation} />
            <div className="min-w-0 space-y-6">
              {extraction ? (
                <>
                  <Warnings warnings={extraction.warnings} rows={view.rows} />
                  <Fields extraction={extraction} rows={view.rows} />
                  <Rows extraction={extraction} rows={view.rows} />
                </>
              ) : page.outdated && <p className="rounded-lg border bg-background px-4 py-3 text-sm">This document was read before fields and tables were supported, so only its text is shown.{STAFF.includes(role) && " Choose Read again to add them."}</p>}
              <Transcription page={page} view={view} />
            </div>
          </div>
        ) : <p className="text-muted-foreground">There is nothing to show until this document is Ready.</p>}
      </main>
    </>
  );
}
