import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PageView } from "@/lib/documents/queries";
import type { View } from "@/lib/documents/place";
import { inspectorHref, type InspectorNavigation } from "./navigation";
import { SourceCanvas } from "./source-canvas";

/** The private original and selected source box share the same zoomable coordinate space. */
export function Original({ documentId, filename, page, pageCount, view, generation, navigation }: {
  documentId: string; filename: string; page: PageView; pageCount: number; view: View; generation: number; navigation: InspectorNavigation;
}) {
  function step(number: number, direction: "previous" | "next") {
    const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
    const label = direction === "previous" ? "Previous page" : "Next page";
    return number >= 1 && number <= pageCount
      ? <Link aria-label={label} title={label} href={inspectorHref({ page: number, line: null, box: null }, view.rows, navigation)}
          scroll={false} prefetch={false} className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-white"><Icon size={16} aria-hidden /></Link>
      : <span aria-hidden className="inline-flex size-9 items-center justify-center text-muted-foreground"><Icon size={16} /></span>;
  }
  return (
    <section aria-label="Original" className="min-w-0 space-y-3 rounded-[var(--pd-radius-card)] bg-[var(--pd-viewer)] p-4 sm:p-5">
      <SourceCanvas key={generation + ":" + view.page} url={"/api/documents/" + documentId + "/pages/" + view.page + "/image?v=" + generation}
        alt={"Page " + view.page + " of " + filename} width={page.width} height={page.height} view={view} />
      <nav aria-label="Pages" className="flex flex-wrap items-center justify-center gap-1 text-sm">
        {step(view.page - 1, "previous")}
        <span aria-current="page" className="font-medium">Page {view.page} of {pageCount}</span>
        {step(view.page + 1, "next")}
        {pageCount > 2 && (
          <form className="ml-2 flex items-center gap-2" method="get">
            {view.rows > 1 && <input type="hidden" name="rows" value={view.rows} />}
            <input type="hidden" name="tab" value={navigation.tab} />
            {navigation.pinnedGeneration !== undefined && <input type="hidden" name="generation" value={navigation.pinnedGeneration} />}
            <label htmlFor="inspector-page" className="sr-only">Page number</label>
            <input key={view.page} id="inspector-page" name="page" type="number" min={1} max={pageCount} defaultValue={view.page} className="w-16 rounded-lg border bg-white px-2 py-1" />
            <button type="submit" className="rounded-lg px-2 py-1 underline underline-offset-4 hover:bg-white">Go to page</button>
          </form>
        )}
      </nav>
      {view.at || view.line ? (
        <p role="status" className="text-center text-xs text-muted-foreground">
          {view.at ? (view.approx ? "The dashed outline is an estimate of where this was read." : "Source outlined on the page.") : "The line is selected in the transcription. Its position on the original is unavailable."}
        </p>
      ) : null}
    </section>
  );
}
