"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, messageOf } from "./api";

type Invite = { id: string; role: string; workspace_id: string | null; expires_at: string };

export function InviteManager({ firmId, isOwner, workspaces, invites }: {
  firmId: string; isOwner: boolean; workspaces: { id: string; name: string }[]; invites: Invite[];
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [role, setRole] = useState("accountant");
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const nameOf = (id: string | null) => workspaces.find((workspace) => workspace.id === id)?.name;

  async function run(action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError(null);
    setLink(null);
    try {
      await action();
      router.refresh();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setPending(false);
    }
  }

  const create = (form: FormData) => run(async () => {
    const workspaceId = role === "admin" ? null : String(form.get("workspaceId") ?? "") || null;
    const invite = await api<{ path: string }>("/api/firms/" + firmId + "/invites", "POST", { role, workspaceId });
    setLink(window.location.origin + invite.path);
  });

  function clearInvite() {
    setLink(null);
    setError(null);
  }

  return (
    <>
      <Button type="button" size="lg" className="pd-team-invite" onClick={() => dialog.current?.showModal()}>
        <Plus data-icon="inline-start" aria-hidden /> Invite member
      </Button>
      <dialog ref={dialog} className="pd-team-dialog" aria-labelledby="invite-member-title" aria-describedby="invite-member-description"
        onClose={clearInvite} onCancel={(event) => { if (pending) event.preventDefault(); }}>
        <div className="pd-team-dialog-body">
          <h2 id="invite-member-title" className="font-display">Invite a member</h2>
          <p id="invite-member-description">The invite link works once and expires after 7 days. Send it privately to the person you want to join.</p>
          <form onSubmit={(event) => { event.preventDefault(); void create(new FormData(event.currentTarget)); }} className="pd-team-invite-form">
            <div>
              <Label htmlFor="invite-role">Role</Label>
              <select id="invite-role" value={role} onChange={(event) => setRole(event.target.value)} disabled={pending}>
                {isOwner && <option value="admin">Admin</option>}
                <option value="accountant">Accountant</option>
                <option value="client">Client user</option>
              </select>
            </div>
            {role !== "admin" && (
              <div>
                <Label htmlFor="invite-workspace">Client</Label>
                <select id="invite-workspace" name="workspaceId" required={role === "client"} disabled={pending}>
                  {role === "accountant" ? <option value="">Assign later</option> : <option value="">Choose a client</option>}
                  {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
                </select>
              </div>
            )}
            {role === "client" && workspaces.length === 0 && <p>Create a client workspace before inviting a client user.</p>}
            <Button type="submit" disabled={pending || (role === "client" && workspaces.length === 0)}>{pending ? "Working…" : "Create invite link"}</Button>
          </form>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          {link && (
            <div className="pd-team-invite-secret">
              <Label htmlFor="invite-link">Copy this link now. It won&apos;t be shown again.</Label>
              <Input id="invite-link" readOnly value={link} onFocus={(event) => event.target.select()} className="font-mono" />
            </div>
          )}
          {invites.length > 0 && (
            <>
              <h3>Active invites</h3>
              <ul className="pd-team-invite-list">
                {invites.map((invite) => (
                  <li key={invite.id}>
                    <span>{invite.role}{nameOf(invite.workspace_id) ? " for " + nameOf(invite.workspace_id) : ""} · expires {invite.expires_at.slice(0, 10)}</span>
                    <Button type="button" variant="outline" size="sm" disabled={pending}
                      onClick={() => void run(async () => { await api("/api/firms/" + firmId + "/invites/" + invite.id, "DELETE"); })}>Withdraw</Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="pd-team-dialog-actions">
            <Button type="button" variant="outline" disabled={pending} onClick={() => dialog.current?.close()}>Close</Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
