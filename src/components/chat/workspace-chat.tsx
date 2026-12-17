"use client";

import { ArrowLeft, ArrowUp, Plus, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, messageOf } from "@/components/app/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ChatMessage } from "@/lib/chat/types";
import { MAX_QUESTION } from "@/lib/retrieval/evidence";
import { ChatAnswer, SourceEvidence } from "./answer";
import { activeQuestion, historyForScope, selectEvidence } from "./chat-view";

type Props = { workspaceId: string; workspaceName: string; documents: { id: string; filename: string }[] };

export function WorkspaceChat({ workspaceId, workspaceName, documents }: Props) {
  const path = "/api/workspaces/" + workspaceId + "/chat";
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<string | null | undefined>();
  const [selectedEvidence, setSelectedEvidence] = useState<string | null>(null);
  const [history, setHistory] = useState<"loading" | "ready" | "failed">("loading");
  const [error, setError] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState("");
  const reading = useRef<AbortController | null>(null);
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const selectedId = documents.some(({ id }) => id === documentId) ? documentId : "";
  const scopedHistory = historyForScope(messages, selectedId);
  const exchange = activeQuestion(scopedHistory, selectedMessage);
  const result = !pendingQuestion && history === "ready" ? (exchange?.result ?? null) : null;
  const evidence = result ? selectEvidence(result, selectedEvidence) : undefined;

  const refreshHistory = useCallback(async () => {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    try {
      const { messages } = await api<{ messages: ChatMessage[] }>(path, "GET", undefined, controller.signal);
      if (controller.signal.aborted) return;
      setMessages(messages);
      setHistory("ready");
    } catch {
      if (!controller.signal.aborted) setHistory("failed");
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, [path]);

  const revalidate = useCallback(() => {
    setHistory("loading");
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    const initial = window.setTimeout(() => { void refreshHistory(); }, 0);
    const timer = window.setInterval(() => {
      if (!document.hidden && !reading.current) void refreshHistory();
    }, 10_000);
    window.addEventListener("focus", revalidate);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", revalidate);
      reading.current?.abort();
      active.current?.abort();
    };
  }, [refreshHistory, revalidate]);

  function clearQuestion() {
    active.current?.abort();
    active.current = null;
    setPendingQuestion("");
    setSelectedMessage(null);
    setSelectedEvidence(null);
    setQuestion("");
    setError("");
  }

  function openQuestion(message: ChatMessage) {
    clearQuestion();
    setSelectedMessage(message.id);
    if (window.matchMedia("(max-width: 1023px)").matches) heading.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (active.current || !text || documents.length === 0) return;
    const controller = new AbortController();
    reading.current?.abort();
    active.current = controller;
    setError("");
    setSelectedMessage(null);
    setSelectedEvidence(null);
    setPendingQuestion(text);
    try {
      const { message } = await api<{ message: ChatMessage }>(path, "POST",
        { question: text, ...(selectedId && { documentId: selectedId }) }, controller.signal);
      if (controller.signal.aborted) return;
      setSelectedMessage(message.id);
      setQuestion("");
    } catch (error) {
      if (!controller.signal.aborted) setError(messageOf(error));
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) {
        setPendingQuestion("");
        revalidate();
      }
    }
  }

  function openEvidence(id: string) {
    setSelectedEvidence(id);
    document.getElementById("chat-evidence-heading")?.focus();
  }

  return (
    <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(10rem,0.95fr)_minmax(0,2.25fr)_minmax(15rem,1.5fr)] lg:gap-5">
      <nav aria-label="Recent questions" className="order-2 min-w-0 space-y-4 rounded-[var(--pd-radius-card)] bg-[var(--pd-neutral)] p-4 lg:order-1">
        <Button type="button" size="lg" className="w-full" onClick={() => { clearQuestion(); input.current?.focus(); }}>
          <Plus aria-hidden /> New question
        </Button>
        <div>
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Recent questions</h2>
          {history === "loading" && <p className="mt-3 text-sm text-muted-foreground" role="status">Loading history…</p>}
          {history === "failed" && <p className="mt-3 text-sm" role="alert">History is unavailable. You can still ask a question.</p>}
          {history === "ready" && scopedHistory.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No questions in this scope yet.</p>}
        </div>
        {history === "ready" && scopedHistory.length > 0 && (
          <ol className="max-h-60 space-y-1 overflow-auto lg:max-h-[62vh]">
            {scopedHistory.map((message) => (
              <li key={message.id}>
                <button type="button" onClick={() => openQuestion(message)} aria-current={exchange?.id === message.id ? "true" : undefined}
                  className={"w-full rounded-lg px-3 py-2 text-left text-sm wrap-anywhere hover:bg-[var(--pd-soft-blue)] " + (exchange?.id === message.id ? "bg-[var(--pd-soft-blue)] font-medium" : "text-muted-foreground")}>
                  {message.question}
                </button>
              </li>
            ))}
          </ol>
        )}
        <Link href={"/w/" + workspaceId} className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:underline"><ArrowLeft size={14} aria-hidden /> Back to documents</Link>
      </nav>
      <section aria-labelledby="chat-heading" className="pd-surface order-1 flex min-h-[36rem] min-w-0 flex-col gap-4 p-4 sm:p-6 lg:order-2 lg:min-h-[76vh]">
        <h1 id="chat-heading" ref={heading} tabIndex={-1} className="font-display text-2xl font-bold">Ask Practice Desk</h1>
        <div className="flex min-w-0 items-center gap-2">
          <Label htmlFor="chat-document" className="sr-only">Search scope</Label>
          <select id="chat-document" value={selectedId} onChange={(event) => { clearQuestion(); setDocumentId(event.target.value); }}
            className="min-w-0 flex-1 truncate rounded-lg bg-[var(--pd-soft)] px-3 py-2.5 text-sm text-muted-foreground">
            <option value="">{workspaceName} · All Ready documents</option>
            {documents.map(({ id, filename }) => <option key={id} value={id}>{filename}</option>)}
          </select>
          <Button title="Refresh documents" aria-label="Refresh documents" size="icon" type="button" variant="ghost" onClick={() => { revalidate(); router.refresh(); }}>
            <RefreshCw aria-hidden />
          </Button>
        </div>
        <div className="flex-1 space-y-4" aria-live="polite">
          {pendingQuestion ? (
            <>
              <p className="ml-auto max-w-[92%] rounded-[var(--pd-radius-card)] bg-[var(--pd-navy)] px-4 py-3 text-white wrap-anywhere">{pendingQuestion}</p>
              <p role="status" className="text-sm text-muted-foreground">Searching published documents and checking citations…</p>
            </>
          ) : history === "ready" && exchange ? (
            <section aria-label="Selected question" className="space-y-4">
              <h2 className="ml-auto max-w-[92%] rounded-[var(--pd-radius-card)] bg-[var(--pd-navy)] px-4 py-3 text-base font-medium text-white wrap-anywhere">{exchange.question}</h2>
              {result ? <ChatAnswer workspaceId={workspaceId} result={result} selected={evidence} onSelect={openEvidence} /> : (
                <div className="space-y-2 rounded-lg bg-[var(--pd-soft)] p-4 text-sm">
                  <p>This answer is superseded. Ask again to see current evidence.</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setQuestion(exchange.question); input.current?.focus(); }}>Use this question</Button>
                </div>
              )}
            </section>
          ) : (
            <div className="rounded-lg bg-[var(--pd-soft)] p-4 text-sm text-muted-foreground">
              {!documents.length ? "No documents are Ready yet. Upload a document or wait for processing to finish before asking." :
                history === "loading" ? "Loading your questions…" : "Ask a standalone question about the documents in this scope."}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {evidence && (
            <a href="#chat-evidence" className="inline-block text-sm font-medium underline underline-offset-4 lg:hidden">Go to source evidence</a>
          )}
        </div>
        <form onSubmit={submit} className="space-y-2">
          <Label htmlFor="chat-question" className="sr-only">Question</Label>
          <div className="flex items-end gap-2 rounded-[var(--pd-radius-card)] border bg-[var(--pd-canvas)] p-2">
            <textarea ref={input} id="chat-question" value={question} onChange={(event) => setQuestion(event.target.value)} required
              aria-describedby="chat-help" maxLength={MAX_QUESTION} rows={2} disabled={!!pendingQuestion || !documents.length}
              className="min-w-0 flex-1 resize-y rounded-lg bg-transparent px-2 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--pd-focus)]"
              placeholder="Ask a question about your documents…" />
            <Button type="submit" title="Ask" aria-label="Ask" size="icon-lg" disabled={!!pendingQuestion || !question.trim() || !documents.length}><ArrowUp aria-hidden /></Button>
          </div>
          <p id="chat-help" className="text-xs text-muted-foreground">Each question is independent. Include the names or references it needs.</p>
        </form>
      </section>
      <div className="order-3 min-w-0 lg:[&>aside]:h-full">
        <SourceEvidence workspaceId={workspaceId} result={result} active={evidence} onSelect={setSelectedEvidence} />
      </div>
    </div>
  );
}
