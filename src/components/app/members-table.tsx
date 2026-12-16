"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Role } from "@/lib/auth/guards";
import { api, messageOf } from "./api";

type Member = { userId: string; name: string; email: string; role: Role; workspaceIds: string[] };

export function MembersTable({ firmId, isOwner, members, workspaces }: {
  firmId: string; isOwner: boolean; members: Member[]; workspaces: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (error) {
      setError(messageOf(error));
    }
    router.refresh();
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <div className="rounded-lg border bg-background">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Person</TableHead><TableHead>Role</TableHead><TableHead>Clients</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow key={member.userId}>
                <TableCell><div className="font-medium">{member.name}</div><div className="text-muted-foreground">{member.email}</div></TableCell>
                <TableCell>
                  {isOwner && member.role !== "owner" ? (
                    <select
                      aria-label={`Role for ${member.name}`} value={member.role} disabled={busy}
                      onChange={(event) => run(() => api(`/api/firms/${firmId}/members/${member.userId}`, "PATCH", { role: event.target.value }))}
                      className="rounded-md border bg-background px-2 py-1"
                    >
                      <option value="admin">admin</option><option value="accountant">accountant</option><option value="client">client</option>
                    </select>
                  ) : member.role}
                </TableCell>
                <TableCell>
                  {member.role === "owner" || member.role === "admin" ? "All clients" : (
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {workspaces.map((workspace) => {
                        const assigned = member.workspaceIds.includes(workspace.id);
                        return (
                          <label key={workspace.id} className="flex items-center gap-1.5">
                            <input
                              type="checkbox" checked={assigned} disabled={busy}
                              onChange={() => run(() => assigned
                                ? api(`/api/workspaces/${workspace.id}/members/${member.userId}`, "DELETE")
                                : api(`/api/workspaces/${workspace.id}/members`, "POST", { userId: member.userId }))}
                            />
                            {workspace.name}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
