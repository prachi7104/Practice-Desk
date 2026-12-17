"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api, messageOf } from "./api";

/** Reads a Ready document again. What is shown now stays until the new reading is complete. */
export function ReadAgain({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/documents/${documentId}/retry`, "POST");
      router.refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(false);
  }
  return (
    <>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void start()}>Read again</Button>
      {error && <span role="alert" className="text-destructive">{error}</span>}
    </>
  );
}
