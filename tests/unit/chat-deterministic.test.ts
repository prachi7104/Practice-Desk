// Answers from published facts without a model, the checks that keep them narrow, and model failures. All wording,
// names and numbers here are synthetic, written for these tests.
import { describe, expect, it, vi } from "vitest";
import { deterministicSelection } from "@/lib/answers/deterministic";
import { validateAnswer } from "@/lib/answers/grounding";
import { answerInput } from "@/lib/answers/prompt";
import { sourceSentences } from "@/lib/answers/source-wording";
import { runChat, type ChatDependencies } from "@/lib/chat/workflow";
import type { ChatResult } from "@/lib/chat/types";
import type { Candidate, Evidence } from "@/lib/retrieval/evidence";
import { requestedParties } from "@/lib/retrieval/query";

const first = "1f7a2c3e-0000-4000-8000-000000000001", second = "1f7a2c3e-0000-4000-8000-000000000002";
type Fact = NonNullable<Evidence["fact"]>;
function fact(id: string, documentId: string, kind: Fact["kind"], role: string, value: string, review = false, name: string | null = null): Evidence {
  return { id, documentId, filename: documentId === first ? "ok-101.pdf" : "zz-202.pdf", generation: 1, page: 1, lineStart: 1, lineEnd: 1,
    box: null, approx: false, kind: "fact", section: null, context: null, text: `${role}: ${value}`, fact: { kind, role, name, value, review } };
}
const evidence = [
  fact("n1", first, "reference", "invoice number", "OK-101"), fact("s1", first, "party", "seller", "Quince Tableware"),
  fact("b1", first, "party", "buyer", "Rowan Bistro"), fact("t1", first, "amount", "Invoice total", "1180.00"),
  fact("u1", first, "amount", "Subtotal", "1000.00"), fact("g1", first, "identifier", "seller", "29AAKCQ1234R1Z5", false, "Quince Tableware"),
  fact("n2", second, "reference", "invoice number", "ZZ-202"), fact("s2", second, "party", "seller", "Juniper Glassworks", true),
  fact("t2", second, "amount", "Total due", "640.00"), fact("r2", second, "reference", "original invoice number", "OK-101"),
];
const answer = (question: string, items = evidence, scope: string | null = null) => {
  const selection = deterministicSelection(question, items, scope);
  return selection ? validateAnswer(selection, items, question)?.answer ?? null : null;
};

describe("deterministic answers", () => {
  it("answers a role for the invoice the question names", () => {
    expect(answer("Who is the seller on invoice OK-101?")?.claims[0]?.text).toBe("seller · Quince Tableware");
    expect(answer("Who issued invoice OK-101?")?.claims[0]?.text).toBe("seller · Quince Tableware");
  });
  it("gives the printed total, not a subtotal or a recalculation", () => {
    expect(answer("What is the invoice total of OK-101?")?.claims[0]?.text).toBe("Invoice total · 1180.00");
    expect(deterministicSelection("What is the subtotal of OK-101?", evidence)).toBeNull();
  });
  it("leaves a question that asks for more than one thing to the model", () => {
    // The total is there, but the question also asks for something else: a single value would look complete.
    expect(deterministicSelection("What does the note on invoice OK-101 say, and what is its total?", evidence)).toBeNull();
    expect(deterministicSelection("Who is the seller on invoice OK-101 and what is its total?", evidence)).toBeNull();
    expect(deterministicSelection("Who issued invoice OK-101, and when?", evidence)).toBeNull();
    // A single request is still answered from the field.
    expect(answer("What is the invoice total of OK-101?")?.claims[0]?.text).toBe("Invoice total · 1180.00");
  });
  it("accepts a total printed under another total wording, such as Amount payable", () => {
    const payable = [fact("n3", first, "reference", "invoice number", "PY-303"), fact("a3", first, "amount", "Amount payable", "2360.00"),
      fact("v3", first, "amount", "Value of supply", "2000.00")];
    expect(answer("What is the invoice total of PY-303?", payable)?.claims[0]?.text).toBe("Amount payable · 2360.00");
    // A label sharing no word or vocabulary phrase with the question is still refused.
    expect(validateAnswer({ selections: [{ kind: "fact", evidenceId: "v3", wording: null, roleEvidenceId: null }] }, payable, "What is the invoice total of PY-303?")).toBeNull();
  });
  it("answers a party's GSTIN when the question names the party", () => {
    expect(answer("What is Quince Tableware's GSTIN?")?.claims[0]?.text).toContain("29AAKCQ1234R1Z5");
  });
  it("declines without a named document, a single value, or an unreviewed fact", () => {
    expect(deterministicSelection("Who is the seller?", evidence)).toBeNull(); // two invoices, none named
    expect(deterministicSelection("Who is the seller on invoice ZZ-202?", evidence)).toBeNull(); // marked for review
    const disagreeing = [...evidence, fact("s3", first, "party", "seller", "Quince Tableware Exports")];
    expect(deterministicSelection("Who is the seller on invoice OK-101?", disagreeing)).toBeNull();
    expect(deterministicSelection("What is the bank account on invoice OK-101?", evidence)).toBeNull();
  });
  it("uses the document a question is limited to", () => {
    expect(answer("Who is the buyer?", evidence, first)?.claims[0]?.text).toBe("buyer · Rowan Bistro");
  });
});

describe("answer checks added after the retrieval benchmark", () => {
  it("refuses a fact from a different invoice than the one the question names", () => {
    const seller = evidence.find(({ id }) => id === "s1")!;
    expect(validateAnswer({ selections: [{ kind: "fact", evidenceId: "s1", wording: null, roleEvidenceId: null }] },
      [seller, evidence.find(({ id }) => id === "n1")!], "Who is the seller on invoice QQ-999?")).toBeNull();
  });
  it("refuses a document number the question already states", () => {
    expect(validateAnswer({ selections: [{ kind: "fact", evidenceId: "n1", wording: null, roleEvidenceId: null }] }, evidence,
      "Why was invoice OK-101 cancelled?")).toBeNull();
  });
  it("treats the issuer of an invoice as its seller, but not the issuer of other documents", () => {
    expect(requestedParties("Who issued invoice OK-101?").roles).toEqual(["seller"]);
    expect(requestedParties("Who was the credit note issued to?").roles).not.toContain("seller");
    expect(requestedParties("Who issued the purchase order for invoice OK-101?").roles).not.toContain("seller");
  });
  it("lets a numbered clause be quoted", () => {
    expect(sourceSentences("7.2 Breakage must be reported within 3 working days after unloading.")).toHaveLength(1);
  });
});

describe("handwritten notes", () => {
  const note: Evidence = { id: "h1", documentId: first, filename: "ok-101.pdf", generation: 1, page: 1, lineStart: 9, lineEnd: 9, box: null,
    approx: false, kind: "annotation", section: null, context: null, text: "Hold until the crate count is confirmed", fact: null };
  const items = [...evidence, note];
  const pick = (wording: string) => ({ kind: "excerpt" as const, evidenceId: "h1", wording, roleEvidenceId: null });
  const total = { kind: "fact" as const, evidenceId: "t1", wording: null, roleEvidenceId: null };
  it("are quoted whole for a question about handwriting, with the answer marked for review", () => {
    const result = validateAnswer({ selections: [pick("Hold until the crate count is confirmed"), total] }, items,
      "What does the handwritten note on invoice OK-101 say, and what is its total?");
    expect(result?.answer).toMatchObject({ status: "partial", uncertainty: "review_required" });
    expect(result?.answer.claims.map(({ text }) => text)).toEqual(["Hold until the crate count is confirmed", "Invoice total · 1180.00"]);
    expect(result?.answer.claims[0]?.sources[0]?.evidenceId).toBe("h1");
    expect(result?.cacheable).toBe(false);
  });
  it("are refused for other questions, or when only part of the note is selected", () => {
    expect(validateAnswer({ selections: [pick("Hold until the crate count is confirmed")] }, items, "What is the payment term on invoice OK-101?")).toBeNull();
    expect(validateAnswer({ selections: [pick("Hold until the crate count")] }, items, "What does the handwritten note on invoice OK-101 say?")).toBeNull();
  });
  it("are shown to the model as handwritten, and an unreadable mark is not offered", () => {
    const shown = JSON.parse(answerInput("What does the handwritten note say?", [note, { ...note, id: "h2", text: "[illegible]" }])).evidence;
    expect(shown[0]).toMatchObject({ excerpts: ["Hold until the crate count is confirmed"], handwritten: true });
    expect(shown[1].excerpts).toEqual([]);
    expect(shown[1].handwritten).toBeUndefined();
  });
});

describe("model availability", () => {
  const snapshot = { version: "1", scope: "scope", ready: 2, failed: 0, processing: 0 };
  const candidates = evidence.map((item): Candidate => ({ ...item, score: 1, bridge: false }));
  function deps(generated: Awaited<ReturnType<ChatDependencies["generate"]>>) {
    return {
      open: vi.fn<ChatDependencies["open"]>().mockResolvedValue({ snapshot, evidence: null, answer: null }),
      retrieve: vi.fn<ChatDependencies["retrieve"]>().mockResolvedValue(candidates),
      generate: vi.fn<ChatDependencies["generate"]>().mockResolvedValue(generated),
      finish: vi.fn<ChatDependencies["finish"]>().mockImplementation(async (_snapshot, result: ChatResult) => ({ id: first, question: "q", documentId: null, createdAt: "", result })),
    };
  }
  for (const failure of ["provider", "quota", "busy", "timeout"] as const) {
    it(`answers a structured question without calling the model, which is ${failure}`, async () => {
      const run = deps({ unavailable: failure });
      const result = (await runChat("Who is the seller on invoice OK-101?", run))?.result;
      expect(result).toMatchObject({ status: "answered", generation: "deterministic", unavailable: null });
      expect(run.generate).not.toHaveBeenCalled();
      expect(run.finish.mock.calls[0]?.at(-1)).toEqual(result?.answer); // cached like any checked answer
    });
    it(`keeps the evidence and caches nothing else when the model is ${failure}`, async () => {
      const run = deps({ unavailable: failure });
      const result = (await runChat("What do the invoices say about delivery?", run))?.result;
      expect(result).toMatchObject({ status: "unavailable", unavailable: failure, answer: null });
      expect(result?.evidence?.length).toBeGreaterThan(0);
      expect(run.finish.mock.calls[0]?.at(-1)).toBeNull();
    });
  }
});
