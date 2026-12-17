"use client";

import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

export function WorkspaceSwitcher({ workspaces, activeId, className }: { workspaces: { id: string; name: string }[]; activeId: string; className?: string }) {
  const router = useRouter();
  return (
    <select
      aria-label="Switch client"
      value={activeId}
      onChange={(event) => router.push(`/w/${event.target.value}`)}
      className={cn("pd-control max-w-full bg-background text-sm font-medium", className)}
    >
      <option value="" disabled>Choose a client</option>
      {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
    </select>
  );
}
