import Link from "next/link";
import { Wordmark } from "@/components/brand/artwork";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-8 px-5 py-16 sm:py-24">
      <Link href="/" aria-label="Practice Desk home"><Wordmark mark /></Link>
      <div className="pd-surface space-y-4 p-6 sm:p-9">
        <h1 className="pd-title">We can’t show you this page.</h1>
        <p className="text-muted-foreground">This page is unavailable or your account doesn’t have access to it.</p>
        <Link href="/firms" className={buttonVariants()}>Go to your practices</Link>
      </div>
    </main>
  );
}
