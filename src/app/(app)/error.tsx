"use client";

import Link from "next/link";
import { Wordmark } from "@/components/brand/artwork";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl space-y-8 px-5 py-16 sm:py-24">
      <Link href="/firms" aria-label="All practices"><Wordmark mark /></Link>
      <div className="pd-surface space-y-4 p-6 sm:p-9">
        <h1 className="pd-title">This page couldn’t load.</h1>
        <p className="text-muted-foreground">The service may be busy. Try again in a moment.</p>
        <Button onClick={reset}>Try again</Button>
      </div>
    </main>
  );
}
