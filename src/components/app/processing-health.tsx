import type { PracticeMetrics } from "@/lib/metrics/queries";

const duration = (seconds: number | null) => seconds === null ? "–"
  : seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds / 3600)} h`;
const share = (part: number, whole: number) => whole === 0 ? "–" : `${Math.round(part / whole * 100)}%`;

/** Counts and timings for this practice only, shown to its owners and admins. */
export function ProcessingHealth({ metrics }: { metrics: PracticeMetrics }) {
  const { documents, last24h, modelCalls, questions } = metrics;
  const failed = Object.entries(documents.failedByStage).filter(([, count]) => count > 0).map(([stage, count]) => `${count} at ${stage}`);
  const items = [
    { label: "Waiting now", value: String(documents.queued + documents.processing),
      detail: documents.oldestQueuedSeconds === null ? "Nothing waiting" : `Oldest waiting ${duration(documents.oldestQueuedSeconds)}` },
    { label: "Failed now", value: String(documents.failed), detail: failed.length ? failed.join(", ") : "No failures" },
    { label: "Upload to Ready, median", value: duration(last24h.medianUploadToReadySeconds),
      detail: `${last24h.readied} ready in 24 h${last24h.neededRetry ? `, ${last24h.neededRetry} retried` : ""}` },
    { label: "Model calls today", value: `${modelCalls.today} / ${modelCalls.todayLimit}`,
      detail: `${modelCalls.forDocuments} for documents, ${modelCalls.forQuestions} for questions in 24 h` },
    { label: "Questions in 24 h", value: String(questions.asked),
      detail: `${share(questions.answerReused + questions.answeredWithoutModel, questions.asked)} answered without a new model call` },
    { label: "Answer time, median", value: questions.medianMs === null ? "–" : `${(questions.medianMs / 1000).toFixed(1)} s`,
      detail: questions.p90Ms === null ? "No questions yet" : `90% within ${(questions.p90Ms / 1000).toFixed(1)} s` },
  ];
  return (
    <section aria-labelledby="processing-heading" className="pd-surface space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="processing-heading" className="font-display text-lg font-bold">Processing health</h2>
        <p className="text-xs text-[var(--pd-muted)]">This practice only · last 24 hours unless stated</p>
      </div>
      <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map(({ label, value, detail }) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5 border-t pt-2.5">
            <dt className="text-sm text-[var(--pd-muted)]">{label}</dt>
            <dd className="font-display text-xl font-bold tabular-nums">{value}</dd>
            <dd className="text-xs text-[var(--pd-muted)]">{detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
