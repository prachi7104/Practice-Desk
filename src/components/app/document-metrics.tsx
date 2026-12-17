import type { DocumentSummary } from "@/lib/documents/summary";

const tones = {
  white: "bg-[var(--pd-white)]",
  accent: "bg-[var(--pd-accent)]",
  blue: "bg-[var(--pd-soft-blue)]",
  neutral: "bg-[var(--pd-neutral)]",
  warning: "bg-[var(--pd-warning)]",
};

export function MetricCard({ label, value, tone = "white", labelFirst = false, detail }: {
  label: string; value: number; tone?: keyof typeof tones; labelFirst?: boolean; detail?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 rounded-[var(--pd-radius-card)] p-3.5 sm:p-5 ${tones[tone]}`}>
      <dt className={`text-sm ${labelFirst ? "text-[var(--pd-muted)]" : "order-2"}`}>{label}</dt>
      <dd className="font-display text-[clamp(1.65rem,3.3vw,2.7rem)] leading-none font-bold tabular-nums">{String(value).padStart(2, "0")}</dd>
      {detail && <dd className="order-3 text-xs text-[var(--pd-muted)]">{detail}</dd>}
    </div>
  );
}

const ARC = "M20 107 A88 88 0 0 1 196 107";

function segments({ total, ready, processing, failed }: DocumentSummary) {
  if (total === 0) return [];
  const states = [
    { count: ready, tone: "var(--pd-accent)" },
    { count: processing, tone: "var(--pd-secondary-blue)" },
    { count: failed, tone: "var(--pd-error-surface)" },
  ].filter(({ count }) => count > 0);
  const gap = states.length === 1 ? 0 : Math.min(7, Math.min(...states.map(({ count }) => count / total * 100)) / 3);
  let offset = 0;
  return states.map(({ count, tone }) => {
    const width = count / total * 100;
    const segment = { tone, length: width - gap, start: offset + gap / 2, rounded: states.length === 1 || (gap >= 7 && width > 13) };
    offset += width;
    return segment;
  });
}

export function DocumentHealth({ summary }: { summary: DocumentSummary }) {
  return (
    <section className="flex min-w-0 flex-col justify-between rounded-[var(--pd-radius-card)] bg-[var(--pd-navy)] p-5 text-[var(--pd-white)] sm:p-6" aria-labelledby="health-heading">
      <h2 id="health-heading" className="font-display text-lg font-bold">Document health</h2>
      <svg className="mx-auto my-1.5 h-[clamp(7rem,14vw,10rem)] w-full max-w-64 overflow-visible" viewBox="0 0 216 128" role="img"
        aria-label={`${summary.readyPercent}% Ready. ${summary.ready} Ready, ${summary.processing} processing or queued, ${summary.failed} failed.`}>
        {summary.total === 0 && <path d={ARC} pathLength="100" fill="none" stroke="var(--pd-raised-navy)" strokeWidth="18" strokeLinecap="round" />}
        {segments(summary).map(({ tone, length, start, rounded }) => (
          <path key={tone} d={ARC} pathLength="100" fill="none" stroke={tone} strokeWidth="18" strokeLinecap={rounded ? "round" : "butt"}
            strokeDasharray={`${length} 200`} strokeDashoffset={-start} />
        ))}
        <text x="108" y="86" textAnchor="middle" fill="var(--pd-white)" className="font-display text-[2.2rem] font-bold tabular-nums">{summary.readyPercent}%</text>
        <text x="108" y="111" textAnchor="middle" fill="var(--pd-nav-muted)" className="text-[0.825rem]">Ready</text>
      </svg>
      {summary.total > 0 && (
        <ul aria-hidden="true" className="mb-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-[var(--pd-nav-text)]">
          {([["Ready", summary.ready, "var(--pd-accent)"], ["Processing", summary.processing, "var(--pd-secondary-blue)"], ["Failed", summary.failed, "var(--pd-error-surface)"]] as const)
            .filter(([, count]) => count > 0).map(([label, count, tone]) => (
              <li key={label} className="flex items-center gap-1.5">
                <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={tone} /></svg>
                <span className="tabular-nums">{count}</span> {label}
              </li>
            ))}
        </ul>
      )}
      <p className="text-sm text-[var(--pd-nav-text)]">{summary.total ? `${summary.total} accessible ${summary.total === 1 ? "document" : "documents"}` : "No documents yet"}</p>
    </section>
  );
}
