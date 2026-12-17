import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { hrefTo } from "@/lib/documents/place";
import type { Field, Source } from "@/lib/extraction/schema";

export function Panel({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-lg border bg-background">
      <h2 className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm font-medium">{title}{note && <span className="font-normal text-muted-foreground">{note}</span>}</h2>
      {children}
    </section>
  );
}

/** Text that shows where it came from when chosen. `scroll` stays off, so the reader keeps their place. */
export function Place({ source, rows, children, label }: { source: Source | null; rows: number; children: ReactNode; label?: string }) {
  if (!source) return <>{children}</>;
  return <Link href={hrefTo(source, rows)} scroll={false} prefetch={false} aria-label={label} className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground">{children}</Link>;
}

export function FieldRow({ name, field, rows }: { name: string; field: Field; rows: number }) {
  return (
    <div className="grid grid-cols-[minmax(7rem,11rem)_1fr] gap-3 px-4 py-2 text-sm">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 wrap-anywhere">
        {field.value === null ? <span className="text-muted-foreground">Not stated</span> : <Place source={field.source} rows={rows}>{field.value}</Place>}
        {field.review && <Badge variant="outline" className="ml-2">Check</Badge>}
        {field.by === "model" && <Badge variant="outline" className="ml-2">Suggested</Badge>}
      </dd>
    </div>
  );
}
