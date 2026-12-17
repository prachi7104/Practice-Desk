import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { ChatResult } from "@/lib/chat/types";
import { hrefTo } from "@/lib/documents/place";
import type { Evidence } from "@/lib/retrieval/evidence";

function Citation({ workspaceId, item }: { workspaceId: string; item: Evidence }) {
  const query = hrefTo({ page: item.page, line: item.lineStart, box: item.box, ...(item.approx && { approx: true as const }) }, 1);
  return (
    <Link prefetch={false} href={`/w/${workspaceId}/documents/${item.documentId}${query}&generation=${item.generation}`} className="wrap-anywhere underline underline-offset-4">
      {item.filename}, p. {item.page}{item.lineStart ? `, line ${item.lineStart}` : ""}
    </Link>
  );
}

const stateMessage = {
  not_found: "Not found in the indexed documents.",
  incomplete: "The available documents do not establish an answer. Some files are still processing or failed.",
  unavailable: "Generated answering is temporarily unavailable. You can review the ranked passages below.",
  partial: "The documents support part of the answer.",
  conflict: "The sources give different rules or values.",
  answered: null,
};

const reasons = {
  timeout: "The provider timed out.",
  rate_limit: "The provider has reached its request limit.",
  quota: "The daily answering budget has been reached.",
  busy: "Model calls are temporarily paused or rate limited.",
  provider: "The answering provider could not be reached or is not configured.",
  invalid_response: "The provider returned a response this application could not read.",
  unverified: "We could not verify an answer from these passages. Review the original evidence below.",
};

const uncertainty = {
  missing_evidence: "Some parts of the question need more evidence.",
  review_required: "One or more extracted fields are marked for review. Check the original.",


};

export function ChatAnswer({ workspaceId, result }: { workspaceId: string; result: ChatResult }) {
  const evidence = new Map(result.evidence.map((item) => [item.id, item]));
  // The model did answer when its choices fail the checks, so "temporarily unavailable" would be wrong.
  const message = result.unavailable === "unverified" ? null : stateMessage[result.status];
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">{result.retrieval === "fresh" ? "Fresh retrieval" : "Reused retrieval"}</Badge>
        {result.generation !== "skipped" && <Badge variant="secondary">{result.generation === "fresh" ? "Fresh generation" : "Reused answer"}</Badge>}
        <span className="self-center text-xs text-muted-foreground">{(result.elapsedMs / 1000).toFixed(2)} s</span>
      </div>
      {message && <p>{message}</p>}
      {result.unavailable && <p className="text-muted-foreground">{reasons[result.unavailable]}</p>}
      {result.answer?.uncertainty && <p className="text-muted-foreground">{uncertainty[result.answer.uncertainty]}</p>}
      {(result.processing > 0 || result.failed > 0) && (
        <p className="text-muted-foreground">
          {result.ready} ready · {result.processing} processing or being refreshed · {result.failed} failed
        </p>
      )}
      {result.answer && result.answer.claims.length > 0 && (
        <ul className="space-y-3">
          {result.answer.claims.map((claim, index) => (
            <li key={index} className="space-y-1">
              <p className="wrap-anywhere leading-relaxed">{claim.text}</p>
              <ul className="space-y-1 text-muted-foreground">
                {claim.sources.map((source, position) => {
                  const item = evidence.get(source.evidenceId);
                  return item && (
                    <li key={position} className="border-l-2 pl-3">
                      <Citation workspaceId={workspaceId} item={item} />
                      {source.quote !== claim.text && <blockquote className="wrap-anywhere">“{source.quote}”</blockquote>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {result.evidence.length > 0 && (
        <details className="rounded-md border px-3 py-2" open={result.status === "unavailable"}>
          <summary className="cursor-pointer font-medium">Ranked passages ({result.evidence.length})</summary>
          <ol className="mt-3 divide-y">
            {result.evidence.map((item) => (
              <li key={item.id} className="space-y-2 py-3 first:pt-0">
                <Citation workspaceId={workspaceId} item={item} />
                {item.section && <p className="wrap-anywhere font-medium">{item.section}</p>}
                {item.fact && <p className="wrap-anywhere">{item.fact.role}{item.fact.name ? ` · ${item.fact.name}` : ""} · {item.fact.value}{item.fact.review && " · Review needed"}</p>}
                {item.text && <blockquote className="whitespace-pre-wrap wrap-anywhere border-l-2 pl-3">{item.text}</blockquote>}
                {item.context && (
                  <div className="space-y-1 text-muted-foreground">
                    <p className="font-medium">Surrounding context</p>
                    {item.contextSource && <Citation workspaceId={workspaceId}
                      item={{ ...item, ...item.contextSource, box: null, approx: false }} />}
                    <p className="whitespace-pre-wrap wrap-anywhere">{item.context}</p>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
