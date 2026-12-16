"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, messageOf } from "./api";
import { leaveTo } from "./navigate";

const KEY = "practice-desk-invite";

/**
 * The token arrives after `#`, so the server never sees it in a URL. It moves to this tab's session
 * storage (to survive signing in), leaves the address bar, and is only ever sent in a POST body.
 */
export function RedeemInvite({ signedInAs }: { signedInAs: string | null }) {
  const [state, setState] = useState<"loading" | "ready" | "missing" | "pending">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = window.location.hash.slice(1);
    if (fromUrl) {
      sessionStorage.setItem(KEY, fromUrl);
      window.history.replaceState(null, "", window.location.pathname);
    }
    const found = sessionStorage.getItem(KEY) !== null;
    queueMicrotask(() => setState(found ? "ready" : "missing"));
  }, []);

  async function accept() {
    setState("pending");
    setError(null);
    try {
      const token = sessionStorage.getItem(KEY);
      const joined = await api<{ firmId: string; workspaceId: string | null }>("/api/invites/redeem", "POST", { token });
      sessionStorage.removeItem(KEY);
      leaveTo(joined.workspaceId ? `/w/${joined.workspaceId}` : `/firms/${joined.firmId}`);
    } catch (error) {
      setError(messageOf(error));
      setState("ready");
    }
  }

  if (state === "loading") return null;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Join a practice</h1>
      {state === "missing" ? (
        <p>Open the full invite link you were sent. Part of it seems to be missing.</p>
      ) : signedInAs ? (
        <>
          <p>You&apos;ll join as <strong>{signedInAs}</strong>. The link works once.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button onClick={accept} disabled={state === "pending"}>Accept invite</Button>
        </>
      ) : (
        <>
          <p>Sign in or create an account to accept this invite.</p>
          <p className="flex gap-4">
            <Link href="/signup?next=invite" className="underline underline-offset-4">Create an account</Link>
            <Link href="/signin?next=invite" className="underline underline-offset-4">Sign in</Link>
          </p>
        </>
      )}
    </div>
  );
}
