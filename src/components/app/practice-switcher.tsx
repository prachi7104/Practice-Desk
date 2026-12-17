"use client";

import { useRouter } from "next/navigation";

export function PracticeSwitcher({ practices, activeId }: { practices: { id: string; name: string }[]; activeId: string }) {
  const router = useRouter();
  return (
    <label className="pd-practice-switch">
      <span>Active practice</span>
      <select aria-label="Switch practice" value={activeId} onChange={(event) => {
        router.push(event.target.value ? `/firms/${event.target.value}` : "/firms");
      }}>
        {practices.map((practice) => <option key={practice.id} value={practice.id}>{practice.name}</option>)}
        <option value="">All practices</option>
      </select>
    </label>
  );
}
