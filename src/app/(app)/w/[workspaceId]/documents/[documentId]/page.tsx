import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Download, ExternalLink } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { ReadAgain } from "@/components/app/read-again";
import { Fields, Rows, Warnings } from "@/components/inspector/fields";
import { inspectorHref, inspectorTabs, selectInspectorTab } from "@/components/inspector/navigation";
import { Original } from "@/components/inspector/original";
import { Transcription } from "@/components/inspector/transcription";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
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
    if (access.workspace.id !== ids.workspaceId) throw missing();
    return access;
  });
  const [user, workspaces, document, generation] = await Promise.all([requireUser(), listWorkspaces(firm.id), getDocument(documentId), getGeneration(documentId)]);
  const shell = { email: user.email, firm, role, workspaces, workspace };
  const query = await searchParams;
  if (query.generation !== undefined && (generation < 1 || query.generation !== String(generation))) {
    return (
      <AppShell {...shell} variant="context" active="documents">
        <main className="px-4 py-6 sm:px-7">
          <section className="pd-surface space-y-4 p-5 sm:p-7">
            <h1 className="pd-title">Citation superseded</h1>
            <p>The document has a newer reading or is no longer available. Ask again for a citation to current evidence.</p>
            <Link href={"/w/" + workspace.id + "/chat"} className={buttonVariants()}><ArrowLeft aria-hidden /> Return to chat</Link>
          </section>
        </main>
      </AppShell>
    );
  }

  const extraction = await getExtraction(documentId, generation);
  const view = readView(query, document.pageCount ?? 1, extraction?.register?.rows.length ?? extraction?.invoice?.items.length ?? 0);
  const page = await getPage(documentId, generation, view.page);
  const { label, detail } = describeStatus(document);
  const tab = selectInspectorTab(query.tab, !!(view.line || view.at), document.reviewCount);
  const navigation = { tab, pinnedGeneration: query.generation !== undefined ? generation : undefined };
  const subtitle = !page || document.refreshing ? detail : null;
  return (
    <AppShell {...shell} variant="context" active="documents">
      <main key={document.id} className="mx-auto max-w-[108rem] space-y-5 px-3 py-4 sm:px-6 sm:py-6">
        <div className="pd-surface flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <Link href={"/w/" + workspace.id} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:underline">
              <ArrowLeft size={15} aria-hidden /> Back to documents
            </Link>
            <h1 className="font-display mt-1 wrap-anywhere text-2xl font-bold md:text-[1.8rem]">{document.filename}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Badge variant="secondary">{label}</Badge>
            {document.reviewCount > 0 && <Badge className="border-transparent bg-[var(--pd-warning)] px-3 py-1.5 text-[var(--pd-warning-text)]">Needs review</Badge>}
            <a href={"/api/documents/" + document.id + "/source"} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline" })}><ExternalLink aria-hidden /> Open original</a>
            {document.status === "ready" && <a href={"/api/documents/" + document.id + "/export"} download className={buttonVariants()}><Download aria-hidden /> Export JSON</a>}
            {document.status === "ready" && !document.refreshing && STAFF.includes(role) && <ReadAgain documentId={document.id} />}
          </div>
        </div>
        {page ? (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Original documentId={document.id} filename={document.filename} page={page} pageCount={document.pageCount ?? 1} view={view} generation={generation} navigation={navigation} />
            <section aria-label="Extracted information" className="pd-surface min-w-0 px-4 py-5 sm:px-6">
              <h2 className="font-display mb-3 text-xl font-bold">Extracted information</h2>
              <nav aria-label="Extraction sections" className="mb-5 flex flex-wrap gap-x-3 border-b sm:justify-between sm:gap-x-4">
                {inspectorTabs.map(([key, text]) => (
                  <Link key={key} href={inspectorHref({ page: view.page, line: view.line, box: view.at, ...(view.approx && { approx: true }) },
                    view.rows, { ...navigation, tab: key })}
                    aria-current={tab === key ? "page" : undefined} prefetch={false} scroll={false}
                    className={"border-b-2 px-1 pb-3 pt-1 text-sm sm:px-2 " + (tab === key ? "border-[var(--pd-navy)] font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}>
                    {text}{key === "warnings" && document.reviewCount > 0 ? " (" + document.reviewCount + ")" : ""}
                  </Link>
                ))}
              </nav>
              <div className="min-w-0 space-y-4">
                {tab === "transcription" ? (
                  <Transcription page={page} view={view} navigation={navigation} />
                ) : !extraction ? (
                  <p className="rounded-lg bg-[var(--pd-soft)] p-4 text-sm">{page.outdated ? "This reading has transcription only." : "There is no structured extraction for this reading."} {STAFF.includes(role) && "Choose Read again to update it."}</p>
                ) : tab === "warnings" ? (
                  <Warnings warnings={extraction.warnings} rows={view.rows} navigation={navigation} currency={extraction.invoice?.currency.value} />
                ) : tab === "items" ? (
                  <Rows extraction={extraction} rows={view.rows} navigation={navigation} />
                ) : (
                  <Fields extraction={extraction} rows={view.rows} navigation={navigation} />
                )}
              </div>
            </section>
          </div>
        ) : <p className="pd-surface p-6 text-muted-foreground">The preview and extracted fields will appear once the document is Ready.</p>}
      </main>
    </AppShell>
  );
}
