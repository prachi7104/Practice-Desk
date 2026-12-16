"use client";

import { useRouter } from "next/navigation";

export function WorkspaceSwitcher({ workspaces, activeId }: { workspaces: { id: string; name: string }[]; activeId: string }) {
  const router = useRouter();
  return (
    <select
      aria-label="Switch client"
      value={activeId}
      onChange={(event) => router.push(`/w/${event.target.value}`)}
      className="rounded-md border bg-background px-2 py-1 font-medium"
    >
      <option value="" disabled>Choose a client</option>
      {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
    </select>
  );
}
