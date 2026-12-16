import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { Role } from "@/lib/auth/guards";
import { SignOutButton } from "./sign-out-button";
import { WorkspaceSwitcher } from "./workspace-switcher";

type Named = { id: string; name: string };

/** Keeps the active practice and client visible on every signed-in page. */
export function AppHeader({ email, firm, role, workspaces = [], workspace }: {
  email: string; firm?: Named; role?: Role; workspaces?: Named[]; workspace?: Named;
}) {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3 text-sm">
        <Link href="/firms" className="font-semibold">Practice Desk</Link>
        {firm && (
          <nav aria-label="Active practice and client" className="flex items-center gap-2">
            <span aria-hidden className="text-muted-foreground">/</span>
            <Link href={`/firms/${firm.id}`} className="hover:underline">{firm.name}</Link>
            {workspaces.length > 0 && (
              <>
                <span aria-hidden className="text-muted-foreground">/</span>
                <WorkspaceSwitcher workspaces={workspaces} activeId={workspace?.id ?? ""} />
              </>
            )}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3">
          {role && <Badge variant="secondary">{role}</Badge>}
          <span className="text-muted-foreground">{email}</span>
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
