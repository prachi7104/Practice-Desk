"use client";

import Link from "next/link";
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
    setPending(true);
    setError(null);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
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
  }

  return (
    <form method="post" onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }} className="space-y-4">
      <h1 className="text-2xl font-semibold">{signup ? "Create an account" : "Sign in"}</h1>
      {signup && (
        <div className="space-y-1.5">
          <Label htmlFor="name">Your name</Label>
          <Input id="name" name="name" autoComplete="name" required maxLength={80} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} required minLength={signup ? 10 : undefined} />
        {signup && <p className="text-sm text-muted-foreground">At least 10 characters.</p>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending} className="w-full">{signup ? "Create account" : "Sign in"}</Button>
      <p className="text-sm text-muted-foreground">
        {signup ? "Already have an account? " : "New here? "}
        <Link href={`/${signup ? "signin" : "signup"}${toInvite ? "?next=invite" : ""}`} className="underline underline-offset-4">
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
