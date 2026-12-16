"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api, messageOf } from "./api";
import { leaveTo } from "./navigate";

export function SignOutButton() {
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    try {
      await api("/api/auth/signout", "POST");
      sessionStorage.clear(); // including any invite this person opened but did not accept
      leaveTo("/signin");
    } catch (error) {
      setError(messageOf(error)); // stay here: looking signed out while still signed in is worse
    }
  }

  return (
    <>
      {error && <span role="alert" className="text-destructive">{error}</span>}
      <Button variant="outline" size="sm" onClick={signOut}>Sign out</Button>
    </>
  );
}
