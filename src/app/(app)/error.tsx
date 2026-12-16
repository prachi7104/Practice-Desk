"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md space-y-4 px-6 py-24">
      <h1 className="text-xl font-semibold">This page couldn&apos;t load</h1>
      <p className="text-muted-foreground">Nothing was lost. The service may be busy, so try again in a moment.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
