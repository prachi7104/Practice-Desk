import { expect, it, vi } from "vitest";
import { runChat, type ChatDependencies } from "@/lib/chat/workflow";
import type { Candidate } from "@/lib/retrieval/evidence";

const snapshot = { version: "1", scope: "scope", ready: 1, failed: 0, processing: 0 };
const id = "80a70b8a-83df-466d-a7e1-fa022f70aafe";
const evidence: Candidate = {
  id: "clause", documentId: id, filename: "contract.pdf", page: 2, generation: 1, lineStart: 6, lineEnd: 6,
  box: null, approx: false, kind: "clause", section: "Delivery", text: "The claim deadline is 14 calendar days.",
  context: null, fact: null, score: 5, bridge: false,
};
const question = "What is the claim deadline?";
const answer = {
  status: "answered" as const, uncertainty: null, claims: [
    { text: evidence.text, sources: [{ evidenceId: evidence.id, quote: evidence.text }] },
  ],
};
const modelResult = { selections: [{ kind: "excerpt", evidenceId: evidence.id, wording: evidence.text, roleEvidenceId: null }] };
function create() {
  return {
    open: vi.fn<ChatDependencies["open"]>().mockResolvedValue({ snapshot, evidence: null, answer: null }),
    retrieve: vi.fn<ChatDependencies["retrieve"]>().mockResolvedValue([evidence]),
    generate: vi.fn<ChatDependencies["generate"]>().mockResolvedValue({ value: modelResult }),
    finish: vi.fn<ChatDependencies["finish"]>().mockImplementation(async (_snapshot, result) =>
      ({ id, question, documentId: null, createdAt: "", result })),
  };
}

it("marks retrieved and generated results reused without calling either provider", async () => {
  const deps = create();
  const first = await runChat(question, deps);
  expect(first?.result).toMatchObject({ retrieval: "fresh", generation: "fresh", answer });
  expect(deps.finish.mock.calls[0]?.at(-1)).toEqual(answer);
  deps.open.mockResolvedValue({ snapshot, evidence: first!.result!.evidence, answer });
  expect((await runChat(question, deps))?.result).toMatchObject({ retrieval: "reused", generation: "reused" });
  expect(deps.generate).toHaveBeenCalledTimes(1);
  expect(deps.retrieve).toHaveBeenCalledTimes(1);
});

it("returns ranked cited evidence and skips answer caching on provider failure", async () => {
  const deps = create();
  deps.generate.mockResolvedValue({ unavailable: "timeout" });
  expect((await runChat(question, deps))?.result).toMatchObject({ status: "unavailable", evidence: [{ id: "clause" }], unavailable: "timeout" });
  expect(deps.finish.mock.calls[0]?.at(-1)).toBeNull();
});

it("cannot cache an unverifiable generated answer", async () => {
  const deps = create();
  deps.generate.mockResolvedValue({ value: { selections: [{ ...modelResult.selections[0], wording: "The claim deadline is 14 minutes." }] } });
  expect((await runChat(question, deps))?.result).toMatchObject({ status: "unavailable", unavailable: "unverified", answer: null });
  expect(deps.finish.mock.calls[0]?.at(-1)).toBeNull();
});

it("requires no searchable evidence before reporting not found", async () => {
  const deps = create();
  deps.retrieve.mockResolvedValue([]);
  expect((await runChat("Who signed the contract?", deps))?.result?.status).toBe("not_found");
  deps.open.mockResolvedValue({ snapshot: { ...snapshot, processing: 1 }, evidence: null, answer: null });
  expect((await runChat("Who signed the contract?", deps))?.result?.status).toBe("incomplete");
  expect(deps.finish.mock.calls[1]?.at(-1)).toBeNull();
});

it("rejects a result if publication races with generation", async () => {
  const deps = create();
  deps.finish.mockResolvedValue(null);
  expect(await runChat(question, deps)).toBeNull();
  expect(deps.finish.mock.calls[0]?.[0]).toEqual(snapshot);
});
