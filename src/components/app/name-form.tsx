"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, messageOf } from "./api";

/** Creates something from a name, then opens it. */
export function NameForm({ label, button, action, goTo }: { label: string; button: string; action: string; goTo: string }) {
  const id = useId();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(form: FormData) {
    setPending(true);
    setError(null);
    try {
      const created = await api<{ id: string }>(action, "POST", { name: form.get("name") });
      router.push(`${goTo}${created.id}`);
      router.refresh();
    } catch (error) {
      setError(messageOf(error));
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }} className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} name="name" required minLength={2} maxLength={120} className="max-w-xs bg-background" />
        <Button type="submit" disabled={pending}>{button}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
