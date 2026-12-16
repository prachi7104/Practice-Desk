import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/components/app/app-header";
import { NameForm } from "@/components/app/name-form";
import { MANAGERS, requireFirm, requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";
import { listWorkspaces } from "@/lib/tenancy/queries";

export const metadata: Metadata = { title: "Clients" };

export default async function FirmPage({ params }: PageProps<"/firms/[firmId]">) {
  const { firmId } = await params;
  const { firm, role } = await guardPage(() => requireFirm(firmId));
  const [user, workspaces] = await Promise.all([requireUser(), listWorkspaces(firm.id)]);
  const manages = MANAGERS.includes(role);
  return (
    <>
      <AppHeader email={user.email} firm={firm} role={role} workspaces={workspaces} />
      <main className="mx-auto max-w-3xl space-y-8 px-6 py-10">
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">Client workspaces</h1>
          {manages && <Link href={`/firms/${firm.id}/members`} className="text-sm underline underline-offset-4">People and invites</Link>}
        </div>
        {workspaces.length === 0 ? (
          <p className="text-muted-foreground">
            {manages ? "No clients yet. Add the first one below." : "You haven't been assigned to a client yet. Ask the practice owner or an admin."}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border bg-background">
            {workspaces.map((workspace) => (
              <li key={workspace.id}>
                <Link href={`/w/${workspace.id}`} className="block px-4 py-3 font-medium hover:bg-muted">{workspace.name}</Link>
              </li>
            ))}
          </ul>
        )}
        {manages && (
          <section className="space-y-3">
            <h2 className="font-medium">Add a client</h2>
            <NameForm label="Client name" button="Add client" action={`/api/firms/${firm.id}/workspaces`} goTo="/w/" />
          </section>
        )}
      </main>
    </>
  );
}
