import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { inspectorHref, type InspectorNavigation } from "./navigation";
import type { Field, Source } from "@/lib/extraction/schema";

export function Panel({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-[var(--pd-radius-card)] border bg-white">
      <h2 className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-[var(--pd-soft)] px-4 py-3 text-sm font-semibold">{title}{note && <span className="font-normal text-muted-foreground">{note}</span>}</h2>
      {children}
    </section>
  );
}

/** Text that shows where it came from when chosen. `scroll` stays off, so the reader keeps their place. */
export function Place({ source, rows, navigation, children, label }: { source: Source | null; rows: number; navigation: InspectorNavigation; children: ReactNode; label?: string }) {
  if (!source) return <>{children}</>;
  return <Link href={inspectorHref(source, rows, navigation)} scroll={false} prefetch={false} aria-label={label} className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground">{children}</Link>;
}

export function FieldRow({ name, field, rows, navigation }: { name: string; field: Field; rows: number; navigation: InspectorNavigation }) {
  return (
    <div className="grid grid-cols-[minmax(7rem,11rem)_1fr] gap-3 px-4 py-2 text-sm">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 wrap-anywhere">
        {field.value === null ? <span className="text-muted-foreground">Not stated</span> : <Place source={field.source} rows={rows} navigation={navigation}>{field.value}</Place>}
        {field.review && <Badge variant="outline" className="ml-2">Check</Badge>}
        {field.by === "model" && <Badge variant="outline" className="ml-2">Suggested</Badge>}
      </dd>
    </div>
  );
}
