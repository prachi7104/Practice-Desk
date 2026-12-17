"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, messageOf } from "./api";
import { leaveTo } from "./navigate";

const KEY = "practice-desk-invite";

/**
 * The token arrives after the fragment marker, so the server never sees it in a URL. It moves to this
 * tab's session storage to survive signing in and is only ever sent in a POST body.
 */
export function RedeemInvite({ signedInAs }: { signedInAs: string | null }) {
  const [state, setState] = useState<"loading" | "ready" | "missing" | "pending">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = window.location.hash.slice(1);
    if (fromUrl) {
      sessionStorage.setItem(KEY, fromUrl);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    const found = sessionStorage.getItem(KEY) !== null;
    queueMicrotask(() => setState(found ? "ready" : "missing"));
  }, []);

  async function accept() {
    if (state === "pending") return;
    setState("pending");
    setError(null);
    try {
      const token = sessionStorage.getItem(KEY);
      const joined = await api<{ firmId: string; workspaceId: string | null }>("/api/invites/redeem", "POST", { token });
      sessionStorage.removeItem(KEY);
      leaveTo(joined.workspaceId ? "/w/" + joined.workspaceId : "/firms/" + joined.firmId);
    } catch (error) {
      setError(messageOf(error));
      setState("ready");
    }
  }

  return (
    <div className="pd-auth-form" aria-busy={state === "loading" || state === "pending"}>
      <div className="pd-auth-heading">
        <h1 className="font-display">Join a practice.</h1>
        {state === "loading" && <p role="status">Checking the invitation…</p>}
        {state === "missing" && <p>Open the full invite link you were sent. Part of it seems to be missing.</p>}
        {(state === "ready" || state === "pending") && (signedInAs
          ? <p>You&apos;ll join as <strong className="wrap-anywhere">{signedInAs}</strong>. The link works once.</p>
          : <p>Sign in or create an account to accept this invite.</p>)}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {(state === "ready" || state === "pending") && (signedInAs
        ? <Button type="button" className="pd-auth-submit" disabled={state === "pending"} onClick={() => void accept()}>
            {state === "pending" ? "Accepting invite…" : "Accept invite"} <ArrowRight data-icon="inline-end" aria-hidden />
          </Button>
        : <>
            <Link href="/signin?next=invite" className="pd-landing-primary">Sign in <ArrowRight aria-hidden size={18} /></Link>
            <p className="pd-auth-alternate"><Link href="/signup?next=invite">Create an account</Link></p>
          </>)}
    </div>
  );
}
