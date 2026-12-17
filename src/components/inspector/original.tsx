import Link from "next/link";
import type { PageView } from "@/lib/documents/queries";
import { hrefTo, type View } from "@/lib/documents/place";

/** The page as it was uploaded, with the chosen place outlined on it. */
export function Original({ documentId, filename, page, pageCount, view, generation }: { documentId: string; filename: string; page: PageView; pageCount: number; view: View; generation: number }) {
  const step = (number: number, text: string) => number >= 1 && number <= pageCount
    ? <Link href={hrefTo({ page: number, line: null, box: null }, view.rows)} scroll={false} prefetch={false} className="underline underline-offset-4">{text}</Link>
    : <span className="text-muted-foreground">{text}</span>;
  const at = view.at;
  return (
    <section aria-label="Original" className="min-w-0 space-y-2 lg:sticky lg:top-4">
      <nav aria-label="Pages" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {step(view.page - 1, "Previous")}
        <span aria-current="page" className="font-medium">Page {view.page} of {pageCount}</span>
        {step(view.page + 1, "Next")}
        {pageCount > 2 && (
          <form className="flex items-center gap-2" method="get">
            {view.rows > 1 && <input type="hidden" name="rows" value={view.rows} />}
            <label htmlFor="page">Go to</label>
            <input key={view.page} id="page" name="page" type="number" min={1} max={pageCount} defaultValue={view.page} className="w-16 rounded-md border bg-background px-2 py-1" />
            <button type="submit" className="underline underline-offset-4">Show</button>
          </form>
        )}
      </nav>
      <div className="max-h-[80vh] overflow-auto rounded-lg border bg-muted">
        <div className="relative">
          {/* Private and drawn on request, so next/image has nothing to add. The reading's number keeps an old copy from being reused. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={view.page} src={`/api/documents/${documentId}/pages/${view.page}/image?v=${generation}`} alt={`Page ${view.page} of ${filename}`}
            width={Math.max(1, Math.round(page.width))} height={Math.max(1, Math.round(page.height))} className="block h-auto w-full"
          />
          {at && (
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden className="pointer-events-none absolute inset-0 size-full">
              <rect x={at[0]} y={at[1]} width={at[2]} height={at[3]} fill="#f59e0b" fillOpacity={0.2} stroke="#b45309" strokeWidth={2} strokeDasharray={view.approx ? "6 4" : undefined} vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </div>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {at ? (view.approx ? "The dashed outline is an estimate of where this was read." : "Outlined on the page above.") : view.line ? "The exact place on the page isn't known." : "Choose any value to see where it was read."}
      </p>
    </section>
  );
}
