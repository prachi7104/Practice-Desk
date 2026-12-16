"use client";

import { Button } from "@/components/ui/button";
import { api } from "./api";
import { leaveTo } from "./navigate";

export function SignOutButton() {
  async function signOut() {
    await api("/api/auth/signout", "POST").catch(() => undefined);
    leaveTo("/signin");
  }
  return <Button variant="outline" size="sm" onClick={signOut}>Sign out</Button>;
}
