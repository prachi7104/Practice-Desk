import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="text-xl font-semibold">We can&apos;t show you this page</h1>
      <p className="mt-2 text-muted-foreground">It doesn&apos;t exist, or your account doesn&apos;t have access to it.</p>
      <Link href="/firms" className="mt-6 inline-block underline underline-offset-4">Go to your practices</Link>
    </main>
  );
}
