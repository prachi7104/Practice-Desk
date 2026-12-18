import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleHelp, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ChatResult } from "@/lib/chat/types";
import type { Evidence } from "@/lib/retrieval/evidence";
import { citationHref } from "./chat-view";

const stateMessage = {
  not_found: "Not found in the indexed documents.",
  incomplete: "The available documents do not establish an answer. Some files are still processing or failed.",
  unavailable: "Generated answering is temporarily unavailable.",
  partial: "The documents support part of the answer.",
  conflict: "These sources disagree. Both are shown; neither is treated as the answer.",
  answered: null,
};

const reasons = {
  timeout: "The provider timed out.",
  rate_limit: "The provider has reached its request limit.",
  quota: "The daily answering budget has been reached.",
  busy: "Model calls are temporarily paused or rate limited.",
  provider: "The answering provider could not be reached or is not configured.",
  invalid_response: "The provider returned a response this application could not read.",
  unverified: "We could not verify an answer from these passages. Review the original evidence.",
};

const uncertainty = {
  missing_evidence: "Some parts of the question need more evidence.",
  review_required: "One or more extracted fields are marked for review. Check the original.",
};

export function ChatAnswer({ workspaceId, result, selected, onSelect }: {
  workspaceId: string; result: ChatResult; selected?: Evidence; onSelect: (id: string) => void;
}) {
  const evidence = new Map(result.evidence.map((item) => [item.id, item]));
  const message = result.unavailable === "unverified" ? null : stateMessage[result.status];
  return (
    <section aria-label="Answer" className="space-y-4 text-sm">
      <div className="flex items-center gap-3 font-semibold">
        <span className="size-7 rounded-full bg-[var(--pd-accent)]" aria-hidden /> Practice Desk
      </div>
      {message && <p>{message}</p>}
      {result.unavailable && <p className="text-muted-foreground">{reasons[result.unavailable]}</p>}
      {result.answer?.uncertainty && <p className="text-muted-foreground">{uncertainty[result.answer.uncertainty]}</p>}
      {!!result.answer?.missing?.length && <p className="text-muted-foreground">Could not verify: {result.answer.missing.join(", ")}.</p>}
      {(result.processing > 0 || result.failed > 0) && (
        <p className="text-muted-foreground">
          {result.ready} ready · {result.processing} processing or being refreshed · {result.failed} failed
        </p>
      )}
      {result.answer && result.answer.claims.length > 0 && (
        <ul className="space-y-4">
          {result.answer.claims.map((claim, index) => (
            <li key={index} className="space-y-3">
              <p className="wrap-anywhere text-base leading-relaxed">{claim.text}</p>
              <ul className="space-y-2">
                {claim.sources.map((source, position) => {
                  const item = evidence.get(source.evidenceId);
                  if (!item) return null;
                  return (
                    <li key={position} className="rounded-lg border bg-[var(--pd-soft)] px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link href={citationHref(workspaceId, item)} prefetch={false} className="min-w-0 wrap-anywhere font-semibold hover:underline">{item.filename}<span className="sr-only">, page {item.page}{item.lineStart ? ", line " + item.lineStart : ""}</span></Link>
                        <Button size="sm" variant={selected?.id === item.id ? "secondary" : "ghost"} type="button"
                          onClick={() => onSelect(item.id)} aria-label={"View evidence for " + item.filename + ", page " + item.page}>
                          View evidence <ArrowUpRight aria-hidden />
                        </Button>
                      </div>
                      <p className="wrap-anywhere text-xs text-muted-foreground">
                        Page {item.page}{item.lineStart ? " · Line " + item.lineStart : ""}{item.section ? " · " + item.section : ""}
                      </p>
                      {source.quote !== claim.text && <blockquote className="mt-2 wrap-anywhere text-sm">“{source.quote}”</blockquote>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {!result.answer?.claims.length && result.evidence.length > 0 && (
        <Button variant="secondary" size="sm" type="button" onClick={() => onSelect(result.evidence[0]!.id)}>
          <FileText aria-hidden /> Review supporting passages
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="secondary">{result.retrieval === "fresh" ? "Fresh retrieval" : "Reused retrieval"}</Badge>
        {result.generation !== "skipped" && <Badge variant="secondary">{result.generation === "fresh" ? "Fresh generation" : result.generation === "deterministic" ? "From extracted fields" : "Reused answer"}</Badge>}
        <span>{(result.elapsedMs / 1000).toFixed(2)} s</span>
      </div>
    </section>
  );
}

export function SourceEvidence({ workspaceId, result, active, onSelect }: {
  workspaceId: string; result: ChatResult | null; active?: Evidence; onSelect: (id: string) => void;
}) {
  const passages = result?.evidence ?? [];
  const index = active ? passages.indexOf(active) : -1;
  return (
    <aside id="chat-evidence" aria-labelledby="chat-evidence-heading" className="min-w-0 space-y-4 rounded-[var(--pd-radius-card)] bg-[var(--pd-neutral)] p-4 sm:p-5">
      <div>
        <h2 id="chat-evidence-heading" tabIndex={-1} className="font-display text-lg font-bold">Source evidence</h2>
        {active && <p className="mt-1 wrap-anywhere text-sm text-muted-foreground">{active.filename}</p>}
      </div>
      {active ? (
        <>
          <div className="flex items-center justify-between gap-1 rounded-lg bg-white px-1.5 py-1">
            <Button size="icon" variant="ghost" type="button" aria-label="Previous evidence" disabled={index <= 0} onClick={() => onSelect(passages[index - 1]!.id)}><ChevronLeft aria-hidden /></Button>
            <p aria-live="polite" className="text-center text-sm">Page {active.page} <span className="text-muted-foreground">· {index + 1} of {passages.length} passages</span></p>
            <Button size="icon" variant="ghost" type="button" aria-label="Next evidence" disabled={index >= passages.length - 1} onClick={() => onSelect(passages[index + 1]!.id)}><ChevronRight aria-hidden /></Button>
          </div>
          <div className="space-y-4 rounded-lg bg-white p-4 text-sm">
            {active.section && <h3 className="wrap-anywhere font-semibold">{active.section}</h3>}
            {active.fact && <p className="wrap-anywhere">{active.fact.role}{active.fact.name ? " · " + active.fact.name : ""} · {active.fact.value}{active.fact.review && " · Review needed"}</p>}
            {active.text && <blockquote className="whitespace-pre-wrap wrap-anywhere rounded-lg bg-[var(--pd-evidence)] p-3 leading-relaxed">{active.text}</blockquote>}
            {active.context && (
              <div className="space-y-2 text-muted-foreground">
                <h3 className="font-medium text-foreground">Surrounding context</h3>
                <p className="whitespace-pre-wrap wrap-anywhere leading-relaxed">{active.context}</p>
                {active.contextSource && <Link href={citationHref(workspaceId, { ...active, ...active.contextSource, box: null, approx: false })} prefetch={false}
                  className="underline underline-offset-4">View context on page {active.contextSource.page}</Link>}
              </div>
            )}
            {active.approx && <p className="text-xs text-muted-foreground">The highlighted source position is an OCR estimate.</p>}
          </div>
          {passages.length > 1 && (
            <label className="block text-xs font-medium">
              Supporting passages
              <select className="mt-1 w-full min-w-0 truncate rounded-lg border bg-white px-2 py-2 text-sm"
                value={active.id} onChange={(event) => onSelect(event.target.value)}>
                {passages.map((item) => <option key={item.id} value={item.id}>{item.filename} · Page {item.page}{item.lineStart ? ", line " + item.lineStart : ""}</option>)}
              </select>
            </label>
          )}
          <Link href={citationHref(workspaceId, active)} prefetch={false} className={buttonVariants({ className: "w-full whitespace-normal text-center", size: "lg" })}>
            Open original document <ArrowUpRight aria-hidden />
          </Link>
        </>
      ) : (
        <p className="flex items-start gap-2 rounded-lg bg-white p-4 text-sm text-muted-foreground"><CircleHelp size={17} className="mt-0.5 shrink-0" aria-hidden />
          {result ? "This question has no source passages." : "Supporting passages will appear here when a question retrieves evidence."}
        </p>
      )}
    </aside>
  );
}
