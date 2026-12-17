import { afterEach, expect, it, vi } from "vitest";
import { ANSWER_VERSION } from "@/lib/answers/grounding";
import { chatStore } from "@/lib/chat/mutations";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: () => ({ rpc }) }));

const access = { userId: "actor", firm: { id: "firm", name: "Firm" }, workspace: { id: "workspace", name: "Workspace" }, role: "owner" as const };
afterEach(() => { vi.restoreAllMocks(); rpc.mockReset(); });

it("hides historical results created by the superseded grounding strategy", async () => {
  const result = { status: "not_found", answerVersion: "grounded-2", answer: null, evidence: [], unavailable: null,
    ready: 1, processing: 0, failed: 0, retrieval: "fresh", generation: "skipped", elapsedMs: 1 };
  const message = { id: "b0ced1ba-bea1-43bf-9df2-7633d98fd1f5", question: "Earlier question", documentId: null, createdAt: "2026-12-17" };
  rpc.mockResolvedValue({ data: [{ ...message, result }, { ...message, result: { ...result, answerVersion: ANSWER_VERSION } }], error: null });

  expect(await chatStore(access).history()).toEqual([
    { ...message, result: null }, { ...message, result: { ...result, answerVersion: ANSWER_VERSION } },
  ]);
  expect(rpc).toHaveBeenCalledWith("chat_history", { p_actor: access.userId, p_workspace: access.workspace.id });
});

it.each(["rpc", "transport"])("safely logs a ledger completion %s failure without retrying", async (failure) => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  if (failure === "rpc") rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "private diagnostics" } });
  else rpc.mockRejectedValue(new Error("private diagnostics"));

  await expect(chatStore(access).ledger.finish("call", { outcome: "schema_valid", ms: 1 })).resolves.toBeUndefined();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith("chat_model_ledger_completion_failed",
    failure === "rpc" ? { outcome: "schema_valid", code: "XX000" } : { outcome: "schema_valid" });
});
