import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app/app-shell";
import { NameForm } from "@/components/app/name-form";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listMyFirms } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Your practices" };

export default async function FirmsPage() {
  const user = await guardPage(requireUser);
  const firms = await listMyFirms();
  return (
    <AppShell email={user.email} variant="context">
      <main className="mx-auto max-w-3xl space-y-8 px-6 py-10">
        <h1 className="pd-title">Your practices</h1>
        {firms.length === 0 ? (
          <p className="text-muted-foreground">
            You&apos;re not in a practice yet. Create your own below, or open the invite link someone sent you.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border bg-background">
            {firms.map((firm) => (
              <li key={firm.id}>
                <Link href={`/firms/${firm.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-muted">
                  <span className="font-medium">{firm.name}</span>
                  <Badge variant="secondary">{firm.role}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <section className="pd-surface space-y-4 p-5">
          <h2 className="font-medium">Create a practice</h2>
          <NameForm label="Practice name" button="Create practice" action="/api/firms" goTo="/firms/" />
        </section>
      </main>
    </AppShell>
  );
}
