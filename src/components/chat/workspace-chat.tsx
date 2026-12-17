"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, messageOf } from "@/components/app/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ChatMessage } from "@/lib/chat/types";
import { MAX_QUESTION } from "@/lib/retrieval/evidence";
import { ChatAnswer } from "./answer";

type Props = { workspaceId: string; documents: { id: string; filename: string }[] };

export function WorkspaceChat({ workspaceId, documents }: Props) {
  const path = `/api/workspaces/${workspaceId}/chat`;
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<"loading" | "ready" | "failed">("loading");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const selectedId = documents.some(({ id }) => id === documentId) ? documentId : "";

  const refreshHistory = useCallback(async () => {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    try {
      const { messages } = await api<{ messages: ChatMessage[] }>(path, "GET", undefined, controller.signal);
      if (controller.signal.aborted) return;
      // The whole result is authoritative, including nulls for superseded answers.
      setMessages(messages);
      setHistory("ready");
    } catch {
      if (!controller.signal.aborted) setHistory("failed");
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, [path]);

  const revalidateVisibleHistory = useCallback(() => {
    if (active.current) return;
    setHistory("loading");
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    const initial = window.setTimeout(() => { void refreshHistory(); }, 0);
    const onFocus = () => revalidateVisibleHistory();
    const timer = window.setInterval(() => {
      if (!document.hidden && !reading.current) void refreshHistory();
    }, 10_000);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      reading.current?.abort();
      active.current?.abort();
    };
  }, [refreshHistory, revalidateVisibleHistory]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || !question.trim()) return;
    const controller = new AbortController();
    reading.current?.abort();
    active.current = controller;
    setError("");
    setPending(true);
    try {
      await api<{ message: ChatMessage }>(path, "POST",
        { question, ...(selectedId && { documentId: selectedId }) }, controller.signal);
      if (controller.signal.aborted) return;
      setQuestion("");
    } catch (error) {
      if (!controller.signal.aborted) setError(messageOf(error));
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) {
        setPending(false);
        revalidateVisibleHistory();
      }
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-4 rounded-lg border bg-background p-4">
        <div className="space-y-2">
          <Label htmlFor="chat-document">Search scope</Label>
          <div className="flex flex-wrap items-center gap-2">
            <select id="chat-document" value={selectedId} onChange={(event) => setDocumentId(event.target.value)}
              disabled={pending} className="max-w-full rounded-md border bg-background px-3 py-2 text-sm">
              <option value="">All Ready documents</option>
              {documents.map(({ id, filename }) => <option key={id} value={id}>{filename}</option>)}
            </select>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { revalidateVisibleHistory(); router.refresh(); }}>Refresh documents</Button>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="chat-question">Question</Label>
          <textarea id="chat-question" value={question} onChange={(event) => setQuestion(event.target.value)} required
            aria-describedby="chat-help" maxLength={MAX_QUESTION} rows={3} disabled={pending}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="What would you like to find in these documents?" />
          <p id="chat-help" className="text-xs text-muted-foreground">Include any names or references needed to answer the question on its own.</p>
        </div>
        <Button type="submit" disabled={pending || !question.trim()}>{pending ? "Searching…" : "Ask"}</Button>
        {pending && <p role="status" className="text-sm text-muted-foreground">Searching published documents and checking citations…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>

      <section aria-labelledby="chat-history" className="space-y-3">
        <h2 id="chat-history" className="text-lg font-semibold">Your chat history</h2>
        {history === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading history…</p>}
        {history === "failed" && <p role="alert" className="text-sm text-muted-foreground">History is temporarily unavailable. You can still ask a question.</p>}
        {history === "ready" && messages.length === 0 && <p className="text-sm text-muted-foreground">Your questions in this workspace will appear here.</p>}
        <ol aria-live="polite" className="space-y-4">
          {[...messages].reverse().map((message) => (
            <li key={message.id} className="space-y-3 rounded-lg border bg-background p-4">
              <div>
                <h3 className="wrap-anywhere font-semibold">{message.question}</h3>
                <p className="text-xs text-muted-foreground">{message.documentId
                  ? documents.find(({ id }) => id === message.documentId)?.filename ?? "Selected document"
                  : "All Ready documents"}</p>
              </div>
              {history === "ready" && (message.result
                ? <ChatAnswer workspaceId={workspaceId} result={message.result} />
                : <div className="space-y-2 text-sm text-muted-foreground">
                    <p>This answer is superseded. Ask again to see current evidence.</p>
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => {
                      setQuestion(message.question);
                      setDocumentId(message.documentId ?? "");
                      document.getElementById("chat-question")?.focus();
                    }}>Use this question</Button>
                  </div>)}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
