"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, messageOf } from "./api";

type Invite = { id: string; role: string; workspace_id: string | null; expires_at: string };

export function InviteManager({ firmId, isOwner, workspaces, invites }: {
  firmId: string; isOwner: boolean; workspaces: { id: string; name: string }[]; invites: Invite[];
}) {
  const router = useRouter();
  const [role, setRole] = useState("accountant");
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const nameOf = (id: string | null) => workspaces.find((workspace) => workspace.id === id)?.name;

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    setLink(null);
    try {
      await action();
      router.refresh();
    } catch (error) {
      setError(messageOf(error));
    }
    setPending(false);
  }

  const create = (form: FormData) => run(async () => {
    const workspaceId = role === "admin" ? null : String(form.get("workspaceId") ?? "") || null;
    const invite = await api<{ path: string }>(`/api/firms/${firmId}/invites`, "POST", { role, workspaceId });
    setLink(window.location.origin + invite.path);
  });

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Invite someone</h2>
        <p className="text-sm text-muted-foreground">Creates a link that works once and expires in 7 days. Send it privately: whoever opens it first gets the access.</p>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void create(new FormData(event.currentTarget)); }} className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="invite-role">Role</Label>
          <select id="invite-role" value={role} onChange={(event) => setRole(event.target.value)} className="block h-8 rounded-md border bg-background px-2">
            {isOwner && <option value="admin">Admin</option>}
            <option value="accountant">Accountant</option>
            <option value="client">Client user</option>
          </select>
        </div>
        {role !== "admin" && (
          <div className="space-y-1.5">
            <Label htmlFor="invite-workspace">Client</Label>
            <select id="invite-workspace" name="workspaceId" required={role === "client"} className="block h-8 rounded-md border bg-background px-2">
              {role === "accountant" && <option value="">Assign later</option>}
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </div>
        )}
        <Button type="submit" disabled={pending}>Create invite link</Button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {link && (
        <div className="space-y-1.5 rounded-lg border bg-background p-4">
          <Label htmlFor="invite-link">Copy this link now. It won&apos;t be shown again.</Label>
          <Input id="invite-link" readOnly value={link} onFocus={(event) => event.target.select()} className="font-mono" />
        </div>
      )}
      {invites.length > 0 && (
        <ul className="divide-y rounded-lg border bg-background text-sm">
          {invites.map((invite) => (
            <li key={invite.id} className="flex items-center justify-between gap-4 px-4 py-2">
              <span>{invite.role}{nameOf(invite.workspace_id) ? ` for ${nameOf(invite.workspace_id)}` : ""} · expires {invite.expires_at.slice(0, 10)}</span>
              <Button variant="outline" size="sm" disabled={pending} onClick={() => run(async () => { await api(`/api/firms/${firmId}/invites/${invite.id}`, "DELETE"); })}>Withdraw</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
