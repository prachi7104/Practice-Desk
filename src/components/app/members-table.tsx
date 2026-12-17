"use client";

import { Ellipsis } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Role } from "@/lib/auth/guards";
import { api, messageOf } from "./api";

type Member = { userId: string; name: string; email: string; role: Role; workspaceIds: string[] };
type Change = { kind: "role"; userId: string; role: Role } | { kind: "assignments"; userId: string };

const labels: Record<Role, string> = { owner: "Owner", admin: "Admin", accountant: "Accountant", client: "Client" };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();

export function MembersTable({ firmId, isOwner, members, workspaces }: {
  firmId: string; isOwner: boolean; members: Member[]; workspaces: { id: string; name: string }[];
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const target = change ? members.find((member) => member.userId === change.userId) : undefined;

  useEffect(() => {
    if (change && !dialog.current?.open) dialog.current?.showModal();
  }, [change]);

  function edit(change: Change) {
    setError(null);
    setChange(change);
  }

  async function run(action: () => Promise<unknown>, closeOnSuccess = false) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      router.refresh();
      if (closeOnSuccess) dialog.current?.close();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Table className="pd-team-table">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Member</TableHead><TableHead scope="col">Role</TableHead>
            <TableHead scope="col">Client access</TableHead><TableHead scope="col"><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => {
            const all = member.role === "owner" || member.role === "admin";
            const assigned = workspaces.filter(({ id }) => member.workspaceIds.includes(id)).map(({ name }) => name);
            return (
              <TableRow key={member.userId}>
                <TableCell>
                  <div className="pd-team-person">
                    <span className="pd-team-avatar" aria-hidden>{initials(member.name)}</span>
                    <div><div className="pd-team-member-name">{member.name}</div><div className="pd-team-email">{member.email}</div></div>
                  </div>
                </TableCell>
                <TableCell>
                  {isOwner && member.role !== "owner" ? (
                    <select aria-label={"Role for " + member.name} value={member.role} disabled={busy} className="pd-team-role"
                      onChange={(event) => edit({ kind: "role", userId: member.userId, role: event.target.value as Role })}>
                      <option value="admin">Admin</option><option value="accountant">Accountant</option><option value="client">Client</option>
                    </select>
                  ) : <span className="pd-team-role">{labels[member.role]}</span>}
                </TableCell>
                <TableCell className="pd-team-access">{all ? "All workspaces" : assigned.join(", ") || "No workspaces assigned"}</TableCell>
                <TableCell className="pd-team-row-action">
                  {!all && (
                    <Button type="button" variant="ghost" size="icon" aria-label={"Manage client access for " + member.name} disabled={busy}
                      onClick={() => edit({ kind: "assignments", userId: member.userId })}>
                      <Ellipsis aria-hidden />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <dialog ref={dialog} className="pd-team-dialog" aria-labelledby="member-change-title" aria-describedby="member-change-description"
        onClose={() => { setChange(null); setError(null); }} onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <div className="pd-team-dialog-body">
          <h3 id="member-change-title" className="font-display">{change?.kind === "role" ? "Change role" : "Manage client access"}</h3>
          {target && change?.kind === "role" && (
            <p id="member-change-description">
              Change <strong>{target.name}</strong> from {labels[target.role]} to {labels[change.role]}? This clears existing client assignments.
              {change.role === "admin" ? " Admins can access every workspace." : " Assign the workspaces they need after the change."}
            </p>
          )}
          {target && change?.kind === "assignments" && (
            <>
              <p id="member-change-description">Choose the workspaces {target.name} can access.</p>
              {workspaces.length === 0 ? <p>No client workspaces yet.</p> : (
                <fieldset className="pd-team-assignments" disabled={busy}>
                  <legend className="sr-only">Client workspaces</legend>
                  {workspaces.map((workspace) => {
                    const assigned = target.workspaceIds.includes(workspace.id);
                    return (
                      <label key={workspace.id}>
                        <input type="checkbox" checked={assigned} onChange={() => void run(() => assigned
                          ? api("/api/workspaces/" + workspace.id + "/members/" + target.userId, "DELETE")
                          : api("/api/workspaces/" + workspace.id + "/members", "POST", { userId: target.userId }))} />
                        {workspace.name}
                      </label>
                    );
                  })}
                </fieldset>
              )}
            </>
          )}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <div className="pd-team-dialog-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={() => dialog.current?.close()}>
              {change?.kind === "role" ? "Cancel" : "Done"}
            </Button>
            {target && change?.kind === "role" && (
              <Button type="button" disabled={busy} onClick={() => void run(() =>
                api("/api/firms/" + firmId + "/members/" + target.userId, "PATCH", { role: change.role }), true)}>
                {busy ? "Changing role…" : "Confirm role change"}
              </Button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
