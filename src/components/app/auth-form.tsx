"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { leaveTo } from "./navigate";

const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don't match.",
  user_already_exists: "An account with this email already exists. Sign in instead.",
  weak_password: "Use a password of at least 10 characters.",
  over_request_rate_limit: "Too many attempts. Wait a few minutes and try again.",
};

export function AuthForm({ mode, toInvite }: { mode: "signin" | "signup"; toInvite: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signup = mode === "signup";

  async function submit(form: FormData) {
    if (pending) return;
    setPending(true);
    setError(null);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    try {
      const { auth } = createBrowserSupabase();
      const { error } = signup
        ? await auth.signUp({ email, password, options: { data: { display_name: String(form.get("name")).trim() } } })
        : await auth.signInWithPassword({ email, password });
      if (error) {
        setError(AUTH_MESSAGES[error.code ?? ""] ?? "That didn't work. Check your details and try again.");
        setPending(false);
        return;
      }
      leaveTo(toInvite ? "/invite" : "/firms");
    } catch {
      setError("We couldn't connect. Try again in a moment.");
      setPending(false);
    }
  }

  return (
    <form method="post" onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }}
      className="pd-auth-form" aria-busy={pending}>
      <div className="pd-auth-heading">
        <h1 className="font-display">{signup ? "Create an account." : "Welcome back."}</h1>
        <p>{signup ? "Set up your accounting workspace." : "Sign in to your accounting workspace."}</p>
      </div>
      {signup && (
        <div className="pd-auth-field">
          <Label htmlFor="name">Your name</Label>
          <Input id="name" name="name" autoComplete="name" required maxLength={80} />
        </div>
      )}
      <div className="pd-auth-field">
        <Label htmlFor="email">Email address</Label>
        <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
      </div>
      <div className="pd-auth-field">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} required
          aria-describedby={signup ? "password-hint" : undefined} minLength={signup ? 10 : undefined} />
        {signup && <p id="password-hint" className="text-sm text-muted-foreground">At least 10 characters.</p>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending} className="pd-auth-submit">
        {pending ? signup ? "Creating account…" : "Signing in…" : signup ? "Create account" : "Sign in"}
        <ArrowRight aria-hidden data-icon="inline-end" />
      </Button>
      <p className="pd-auth-alternate">
        {signup ? "Already have an account? " : "New to Practice Desk? "}
        <Link href={(signup ? "/signin" : "/signup") + (toInvite ? "?next=invite" : "")}>
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
