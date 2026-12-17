import type { ChatMessage, ChatResult } from "@/lib/chat/types";
import { hrefTo } from "@/lib/documents/place";
import type { Evidence } from "@/lib/retrieval/evidence";

export function historyForScope(messages: ChatMessage[], documentId: string) {
  return messages.filter((message) => (message.documentId ?? "") === documentId).toReversed();
}

export function activeQuestion(history: ChatMessage[], selected: string | null | undefined) {
  if (selected === undefined) return history[0];
  return selected === null ? undefined : history.find(({ id }) => id === selected);
}

export function selectEvidence(result: ChatResult, requestedId: string | null) {
  const citedId = result.answer?.claims.flatMap((claim) => claim.sources)[0]?.evidenceId;
  return result.evidence.find(({ id }) => id === requestedId) ??
    result.evidence.find(({ id }) => id === citedId) ?? result.evidence[0];
}

export function citationHref(workspaceId: string, item: Evidence) {
  const query = hrefTo({ page: item.page, line: item.lineStart, box: item.box, ...(item.approx && { approx: true as const }) }, 1);
  return "/w/" + workspaceId + "/documents/" + item.documentId + query + "&generation=" + item.generation;
}
