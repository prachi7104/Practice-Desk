import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { DocumentHealth, MetricCard } from "@/components/app/document-metrics";
import { Greeting } from "@/components/app/greeting";
import { NewClientButton } from "@/components/app/new-client-button";
import { ProcessingHealth } from "@/components/app/processing-health";
import { LayeredSquares } from "@/components/brand/artwork";
import { MANAGERS, requireFirm, requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { getPracticeOverview } from "@/lib/documents/overview";
import { getPracticeMetrics } from "@/lib/metrics/queries";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Practice overview" };

export default async function FirmPage({ params }: PageProps<"/firms/[firmId]">) {
  const { firmId } = await params;
  const { firm, role, userId } = await guardPage(() => requireFirm(firmId));
  const [user, workspaces] = await Promise.all([requireUser(), listWorkspaces(firm.id)]);
  const { firstName, summary, clients } = await getPracticeOverview(firm.id, userId, workspaces);
  const manages = MANAGERS.includes(role);
  // Only owners and admins see processing health; the database refuses anyone else as well.
  const metrics = manages ? await getPracticeMetrics(userId, firm.id) : null;

  return (
    <AppShell email={user.email} firm={firm} role={role} workspaces={workspaces} active="overview">
      <main className="mx-auto w-full max-w-[100rem] min-w-0 space-y-5 px-4 py-5 sm:px-6 lg:space-y-6 lg:px-8 lg:py-8">
        <div className="text-sm text-[var(--pd-muted)]">Your practice / <span aria-current="page">Overview</span></div>
        <section className="flex min-h-40 items-center justify-between gap-3 overflow-hidden rounded-[var(--pd-radius-card)] bg-[var(--pd-soft-blue)] p-5 sm:min-h-44 sm:p-7">
          <div className="min-w-0 space-y-2">
            <p className="pd-eyebrow">Practice overview</p>
            <h1 className="font-display text-[clamp(1.8rem,3.1vw,3rem)] leading-tight font-bold wrap-anywhere">
              <Greeting />{firstName ? `, ${firstName}.` : "."}
            </h1>
            <p className="text-sm text-[var(--pd-muted)] sm:text-base">Here&apos;s what&apos;s happening across your clients.</p>
          </div>
          <LayeredSquares className="hidden h-32 w-32 shrink-0 text-[var(--pd-graphic)] opacity-50 sm:block lg:h-39 lg:w-39" />
        </section>

        <div className="grid gap-4 md:grid-cols-[0.85fr_1fr]">
          <DocumentHealth summary={summary} />
          <dl className="grid min-w-0 grid-cols-2 gap-3 sm:gap-4">
            <MetricCard label="Ready" value={summary.ready} tone="accent" />
            <MetricCard label="Processing" value={summary.processing} tone="neutral" detail="Includes queued and waiting" />
            <MetricCard label="Needs review" value={summary.review} tone="warning" />
            <MetricCard label="Client workspaces" value={workspaces.length} />
          </dl>
        </div>

        <section aria-labelledby="clients-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="clients-heading" className="font-display text-xl font-bold sm:text-2xl">Your clients</h2>
            {manages && <NewClientButton firmId={firm.id} />}
          </div>
          {clients.length === 0 ? (
            <p className="pd-surface p-5 text-sm text-[var(--pd-muted)]">
              {manages ? "Create a client to start uploading documents." : "Ask a practice manager to assign you a client workspace."}
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {clients.map((client) => (
                <li key={client.id} className="min-w-0">
                  <Link href={`/w/${client.id}`} className="pd-surface block h-full space-y-2.5 p-4 transition-colors hover:border-[var(--pd-graphic)] sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[var(--pd-radius-card)] bg-[var(--pd-soft-blue)] text-sm font-semibold">
                        {client.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toLocaleUpperCase()}
                      </span>
                      <ArrowUpRight size={17} aria-hidden="true" className="text-[var(--pd-muted)]" />
                    </div>
                    <h3 className="font-display font-bold wrap-anywhere">{client.name}</h3>
                    <p className="text-sm text-[var(--pd-muted)]">{client.count} {client.count === 1 ? "document" : "documents"}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        {metrics && <ProcessingHealth metrics={metrics} />}
        {manages && (
          <section id="practice-settings" aria-labelledby="settings-heading" className="scroll-mt-20 border-t pt-5">
            <h2 id="settings-heading" className="font-display text-lg font-bold">Practice settings</h2>
            <dl className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm">
              <dt className="text-[var(--pd-muted)]">Practice name</dt>
              <dd>{firm.name}</dd>
            </dl>
            <Link href={`/firms/${firm.id}/members`} className="mt-2 inline-block text-sm underline underline-offset-4">Manage team access</Link>
          </section>
        )}
      </main>
    </AppShell>
  );
}
