"use client";

import { useRef } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NameForm } from "./name-form";

export function NewClientButton({ firmId }: { firmId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button size="lg" className="min-h-10 gap-2 px-4" onClick={() => dialog.current?.showModal()}>
        <Plus aria-hidden="true" /> New client
      </Button>
      <dialog ref={dialog} aria-labelledby="new-client-heading"
        className="pd-surface m-auto w-[calc(100%_-_2rem)] max-w-md p-5 text-foreground shadow-lg backdrop:bg-[var(--pd-navy)]/55 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="new-client-heading" className="font-display text-xl font-bold">New client</h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => dialog.current?.close()}><X aria-hidden="true" /></Button>
        </div>
        <NameForm label="Client name" button="Create client" action={`/api/firms/${firmId}/workspaces`} goTo="/w/" />
      </dialog>
    </>
  );
}
