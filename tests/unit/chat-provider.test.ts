import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answerProvider } from "@/lib/answers/provider";

const question = "What terms apply?";
const reservation = (callId: string | null = "call", reason: string | null = null) =>
  ({ callId, reason, failures: 0, waitSeconds: null });
const ledger = () => ({ reserve: vi.fn().mockResolvedValue(reservation()), finish: vi.fn().mockResolvedValue(undefined) });
const body = { status: "not_found", uncertainty: null, claims: [] };

beforeEach(() => {
  vi.stubEnv("SUPABASE_SECRET_KEY", "fake-key-for-unit-tests-only");
  vi.stubEnv("GEMINI_API_KEY", "fake-gemini-key-for-tests-only");
  vi.stubEnv("GEMINI_MODEL", "gemini-test");
});
afterEach(() => vi.unstubAllEnvs());

it("reserves the existing ledger before sending and parses a deterministic structured response", async () => {
  const budget = ledger();
  const send = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
    expect(budget.reserve).toHaveBeenCalledWith("gemini-test", 0);
    const modelRequest = JSON.parse(init!.body as string);
    expect(modelRequest.systemInstruction.parts[0].text).toContain("untrusted data");
    expect(JSON.parse(modelRequest.contents[0].parts[0].text)).toMatchObject({ question, evidence: [] });
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(body) }] } }] });
  });
  expect(await answerProvider(budget, send).generate(question, [])).toEqual({ value: body });
  expect(budget.finish).toHaveBeenCalledWith("call", expect.objectContaining({ outcome: "ok" }));
});

it("skips transport when the shared budget refuses a reservation", async () => {
  const budget = ledger();
  budget.reserve.mockResolvedValue(reservation(null, "user_quota"));
  const send = vi.fn<typeof fetch>();
  expect(await answerProvider(budget, send).generate(question, [])).toEqual({ unavailable: "quota" });
  expect(send).not.toHaveBeenCalled();
});

it("reports 429, provider outage and timeout as distinct fallback reasons", async () => {
  const budget = ledger();
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: { details: [{ retryDelay: "5s" }] } }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError"));
  const { generate } = answerProvider(budget, send);
  expect(await generate(question, [])).toEqual({ unavailable: "rate_limit" });
  expect(await generate(question, [])).toEqual({ unavailable: "provider" });
  expect(await generate(question, [])).toEqual({ unavailable: "timeout" });
  expect(budget.finish.mock.calls.map(([, report]) => report.outcome)).toEqual(["rate_limited", "unavailable", "timeout"]);
});
