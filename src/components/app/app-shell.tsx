import Link from "next/link";
import { BotMessageSquare, Files, LayoutGrid, Menu, Settings, UsersRound } from "lucide-react";
import { Wordmark } from "@/components/brand/artwork";
import { MANAGERS, type Role } from "@/lib/auth/guards";
import { listMyFirms } from "@/lib/tenancy/queries";
import { PracticeSwitcher } from "./practice-switcher";
import { SignOutButton } from "./sign-out-button";
import { WorkspaceSwitcher } from "./workspace-switcher";

type Named = { id: string; name: string };
type Active = "overview" | "documents" | "chat" | "team" | "settings";
type ShellProps = {
  email: string; firm?: Named; role?: Role; workspaces?: Named[]; workspace?: Named;
  active?: Active; variant?: "sidebar" | "context"; children: React.ReactNode;
};

export async function AppShell({ children, email, firm, role, workspace, workspaces = [], active, variant = "sidebar" }: ShellProps) {
  const practices = firm ? await listMyFirms() : [];
  const base = firm ? `/firms/${firm.id}` : "/firms";
  const selected = workspace ?? workspaces[0];
  const client = selected ? `/w/${selected.id}` : null;
  const manages = !!role && MANAGERS.includes(role);
  const links = [
    { key: "overview", label: "Overview", icon: LayoutGrid, href: base },
    ...(client ? [
      { key: "documents", label: "Documents", icon: Files, href: client },
      { key: "chat", label: "Ask AI", icon: BotMessageSquare, href: `${client}/chat` },
    ] : []),
    ...(firm && manages ? [
      { key: "team", label: "Team members", icon: UsersRound, href: `${base}/members` },
      { key: "settings", label: "Settings", icon: Settings, href: `${base}#practice-settings` },
    ] : []),
  ];
  const navigation = (
    <>
      {firm && <PracticeSwitcher practices={practices} activeId={firm.id} />}
      <nav aria-label="Practice workspace" className="pd-navigation">
        <span className="pd-nav-label">Workspace</span>
        {links.map(({ key, label, icon: Icon, href }) => (
          <Link aria-current={active === key ? "page" : undefined} key={key} href={href}>
            <Icon aria-hidden="true" size={19} strokeWidth={1.7} />{label}
          </Link>
        ))}
      </nav>
    </>
  );

  return (
    <div className={variant === "sidebar" ? "pd-shell" : "pd-context-shell"}>
      <a href="#main-content" className="sr-only focus:not-sr-only pd-skip-link">Skip to content</a>
      {variant === "sidebar" && (
        <aside className="pd-sidebar">
          <Link href="/firms" aria-label="All practices"><Wordmark /></Link>
          {navigation}
          <div className="pd-sidebar-footer">
            <div className="pd-profile" aria-label="Signed-in account">
              <span className="pd-avatar" aria-hidden="true">{email.slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0"><span className="block truncate" title={email}>{email}</span>
                {role && <span className="block capitalize text-(--pd-nav-muted)">{role}</span>}
              </span>
            </div>
            <SignOutButton />
          </div>
        </aside>
      )}
      <div className="pd-shell-content">
        <header className={variant === "context" ? "pd-context-header" : "pd-mobile-header"}>
          <Link href="/firms" aria-label="All practices" className="pd-header-brand"><Wordmark /></Link>
          <div className="pd-header-context" aria-label="Active practice and client">
            {firm && <Link href={base} className="hover:underline">{firm.name}</Link>}
            {workspace && <><span aria-hidden="true" className="pd-header-divider">/</span><span>{workspace.name}</span></>}
          </div>
          {variant === "context" && workspaces.length > 1 && (
            <div className="pd-context-switch"><WorkspaceSwitcher workspaces={workspaces} activeId={workspace?.id ?? ""} /></div>
          )}
          <details className="pd-navigation-menu">
            <summary aria-label="Workspace navigation"><Menu size={21} aria-hidden="true" /></summary>
            <div className="pd-navigation-popover">
              {navigation}
              {workspaces.length > 0 && <WorkspaceSwitcher workspaces={workspaces} activeId={workspace?.id ?? ""} />}
              <SignOutButton />
            </div>
          </details>
        </header>
        <div id="main-content" tabIndex={-1}>{children}</div>
      </div>
    </div>
  );
}
