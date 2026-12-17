import { describe, expect, it } from "vitest";
import { activeQuestion, citationHref, historyForScope, selectEvidence } from "@/components/chat/chat-view";
import { inspectorHref, selectInspectorTab } from "@/components/inspector/navigation";
import type { ChatMessage, ChatResult } from "@/lib/chat/types";
import type { Evidence } from "@/lib/retrieval/evidence";

function message(id: string, documentId: string | null): ChatMessage {
  return { id, documentId, question: id, createdAt: "2026-12-17", result: null };
}

const passage = (id: string): Evidence => ({
  id, documentId: "local-doc", filename: "synthetic.pdf", page: 3, generation: 7, lineStart: 5, lineEnd: 6,
  box: [0.2, 0.1, 0.3, 0.4], approx: true, kind: "clause", section: null, text: "Synthetic evidence",
  context: null, fact: null,
});

describe("chat research panels", () => {
  const all = message("workspace scope", null);
  const first = message("invoice scope", "invoice");
  const last = message("invoice again", "invoice");
  const history = [all, first, last];

  it("loads the newest question for the current scope without showing another scope's selected answer", () => {
    expect(historyForScope(history, "invoice")).toEqual([last, first]);
    const workspaceScope = historyForScope(history, "");
    expect(activeQuestion(workspaceScope, undefined)).toEqual(all);
    expect(activeQuestion(workspaceScope, first.id)).toBeUndefined();
    expect(activeQuestion(workspaceScope, null)).toBeUndefined();
  });

  it("keeps the whole set of ranked passages accessible when no answer was verified", () => {
    const one = passage("one");
    const two = passage("two");
    const result: ChatResult = {
      status: "unavailable", unavailable: "unverified", answer: null, answerVersion: "source-bound-3",
      evidence: [one, two], retrieval: "fresh", generation: "fresh", elapsedMs: 5, ready: 1, processing: 0, failed: 0,
    };
    expect(selectEvidence(result, null)).toBe(one);
    expect(selectEvidence(result, "two")).toBe(two);
    expect(selectEvidence(result, "other workspace")).toBe(one);
  });

  it("shows the cited passage first even when retrieval ranked another passage higher", () => {
    const one = passage("one");
    const two = passage("two");
    const result: ChatResult = {
      status: "answered", unavailable: null, answer: { status: "answered", uncertainty: null,
        claims: [{ text: "Source-bound statement", sources: [{ evidenceId: "two", quote: two.text }] }] },
      answerVersion: "source-bound-3", evidence: [one, two], retrieval: "fresh", generation: "fresh", elapsedMs: 5,
      ready: 1, processing: 0, failed: 0,
    };
    expect(selectEvidence(result, null)).toBe(two);
    expect(selectEvidence(result, "one")).toBe(one);
  });

  it("pins source links to the original reading and carries the OCR location", () => {
    const url = new URL(citationHref("local-workspace", passage("cite")), "http://localhost");
    expect(url.pathname).toBe("/w/local-workspace/documents/local-doc");
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: "3", line: "5", at: "0.2,0.1,0.3,0.4", approx: "1", generation: "7" });
  });
});

describe("document tabs", () => {
  it("defaults to the source transcription for citations, warnings when needed, or fields", () => {
    expect(selectInspectorTab(undefined, true, 1)).toBe("transcription");
    expect(selectInspectorTab("invalid", false, 1)).toBe("warnings");
    expect(selectInspectorTab(undefined, false, 0)).toBe("fields");
    expect(selectInspectorTab("items", true, 1)).toBe("items");
  });

  it("preserves the source, table part and generation across inspector navigation", () => {
    const query = inspectorHref({ page: 3, line: 5, box: [0.2, 0.1, 0.3, 0.4], approx: true }, 4,
      { tab: "warnings", pinnedGeneration: 7 });
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      page: "3", line: "5", at: "0.2,0.1,0.3,0.4", approx: "1", rows: "4", tab: "warnings", generation: "7",
    });
  });
});
