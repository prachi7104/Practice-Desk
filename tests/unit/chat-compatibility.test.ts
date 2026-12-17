// Question-to-evidence compatibility and explicit conflicts. All wording here is synthetic, written for these tests.
import { describe, expect, it, vi } from "vitest";
import { ANSWER_VERSION, validateAnswer } from "@/lib/answers/grounding";
import { identifierSubject, requestedType, sectionNumbers } from "@/lib/answers/compatibility";
import { runChat, type ChatDependencies } from "@/lib/chat/workflow";
import type { Candidate, Evidence } from "@/lib/retrieval/evidence";

const contract = "6d1d3a52-8f43-4a37-9a51-0f1a5f0b2c11";
const policy = "8b0e6b8e-3a8e-4b8e-9f3a-2c0c6a8d7e21";
const invoice = "0c2f6a77-1b7d-4f0e-8a54-77b9b1f2e0a3";

function item(id: string, text: string, data: Partial<Evidence> = {}): Evidence {
  return { id, documentId: contract, filename: "carrier-terms.pdf", generation: 1, page: 1, lineStart: 1, lineEnd: 2,
    box: null, approx: false, kind: "clause", section: null, context: null, fact: null, text, ...data };
}
const quote = (evidence: Evidence, wording: string) => ({ kind: "excerpt", evidenceId: evidence.id, wording, roleEvidenceId: null });
const fact = (evidence: Evidence, role: Evidence | null = null) => ({ kind: "fact", evidenceId: evidence.id, wording: null, roleEvidenceId: role?.id ?? null });
const check = (selections: unknown[], evidence: Evidence[], question: string) => validateAnswer({ selections }, evidence, question);

const generalRule = "Ordinary lateness claims must be lodged within 45 calendar days after the agreed arrival date.";
const general = item("general", generalRule + " A courier scan alone is not proof of arrival.", { section: "02. Scope › 2.1 Lateness claims" });
const specificRule = "For a late frozen-goods consignment, a claim must be lodged within 7 calendar days after the agreed arrival date.";
const precedenceSentence = "This rule overrides the ordinary lateness deadline in Section 02.";
const specific = item("specific", specificRule + " " + precedenceSentence + " A carrier incident report is not itself a claim.", {
  page: 11, section: "11. Annex B: frozen goods › 11.3 Frozen-goods claims",
});
const disputeRule = "The accounts team shall record billing disputes within 15 business days of receiving the tax invoice.";
const disputes = item("disputes", disputeRule + " The billing interval is separate from the claims interval.", {
  page: 7, section: "07. Billing disputes › 7.1 Recording disputes",
});
const frozenQuestion = "What is the deadline to lodge a claim for a late frozen-goods consignment?";

describe("explicit overrides", () => {
  const evidence = [general, specific, disputes];
  it("refuses a general rule that another clause overrides for what the question asks about", () => {
    expect(check([quote(general, generalRule)], evidence, frozenQuestion)).toBeNull();
  });
  it("accepts the specific rule together with its precedence sentence", () => {
    expect(check([quote(specific, specificRule), quote(specific, precedenceSentence)], evidence, frozenQuestion)?.answer)
      .toMatchObject({ status: "answered", claims: [{ text: specificRule }, { text: precedenceSentence }] });
  });
  it("still answers a question about the general case with the general rule", () => {
    expect(check([quote(general, generalRule)], evidence, "What is the deadline for ordinary lateness claims?")?.answer.claims[0]?.text)
      .toBe(generalRule);
  });
  it("reads section numbers from heading paths", () => {
    expect(sectionNumbers("02. Scope › 2.1 Lateness claims")).toEqual(["2", "2.1"]);
  });
});

describe("subject and answer type", () => {
  const evidence = [general, specific, disputes];
  it("refuses a true time limit about a different subject", () => {
    expect(check([quote(disputes, disputeRule)], evidence, frozenQuestion)).toBeNull();
  });
  it("accepts the same sentence for its own subject", () => {
    expect(check([quote(disputes, disputeRule)], evidence, "How long do we have to record a billing dispute?")?.answer.status).toBe("answered");
  });
  it("refuses a precedence sentence offered without the rule it qualifies", () => {
    expect(check([quote(specific, precedenceSentence)], evidence, "How long is the window for a billing dispute?")).toBeNull();
  });
  it("refuses a deadline offered for an amount question", () => {
    expect(requestedType("What penalty does the carrier pay for a late frozen-goods consignment?")).toBe("amount");
    expect(check([quote(specific, specificRule)], evidence, "What penalty does the carrier pay for a late frozen-goods consignment?")).toBeNull();
  });
  it("accepts a paraphrased question that shares the subject through the vocabulary", () => {
    const chilled = item("chilled", "For a delayed refrigerated shipment, a claim must be received within 10 calendar days after delivery.");
    expect(check([quote(chilled, chilled.text)], [chilled], "Our cold chain consignment arrived late. How long do we have to file?")?.answer.status)
      .toBe("answered");
  });
});

describe("negated statements", () => {
  const rule = "Closing a support ticket does not waive a pending claim.";
  const closeout = item("closeout", rule + " Open items must stay in the closeout list.", { section: "18. Closeout" });
  it("cites a correct negative rule", () => {
    expect(check([quote(closeout, rule)], [closeout], "Does closing a support ticket waive a pending claim?")?.answer.claims[0]?.text).toBe(rule);
  });
  it("still refuses the negation removed", () => {
    expect(check([quote(closeout, "Closing a support ticket waives a pending claim.")], [closeout], "Does closing a support ticket waive a pending claim?")).toBeNull();
  });
});

describe("parties and identifiers", () => {
  const seller = item("seller", "Seller: Harbour Paper Mills", { kind: "text", documentId: invoice,
    fact: { kind: "party", role: "seller", name: null, value: "Harbour Paper Mills", review: false } });
  const buyer = item("buyer", "Bill to: Lantern Studio", { kind: "text", documentId: invoice,
    fact: { kind: "party", role: "buyer", name: null, value: "Lantern Studio", review: false } });
  const sellerId = item("seller-id", "GSTIN 07HARBR1234P1Z5", { kind: "text", documentId: invoice,
    fact: { kind: "identifier", role: "seller", name: "Harbour Paper Mills", value: "07HARBR1234P1Z5", review: false } });
  const evidence = [seller, buyer, sellerId];
  it("refuses a party's name for a question about its bank account or revenue", () => {
    expect(check([fact(seller)], evidence, "What is Harbour Paper Mills' bank account number?")).toBeNull();
    expect(check([fact(buyer)], evidence, "What was Lantern Studio's total revenue for last year?")).toBeNull();
  });
  it("answers who the parties are", () => {
    expect(check([fact(seller)], evidence, "Who is the seller on this invoice?")?.answer.claims[0]?.text).toBe("seller · Harbour Paper Mills");
    expect(check([fact(buyer)], evidence, "Which company is billed to?")?.answer.status).toBe("answered");
  });
  it("refuses another party's GSTIN for a named party", () => {
    expect(identifierSubject("What is Lantern Studio's GSTIN?")).toBe("Lantern Studio");
    expect(check([fact(sellerId)], evidence, "What is Lantern Studio's GSTIN?")).toBeNull();
    expect(check([fact(sellerId)], evidence, "What is the GSTIN of Lantern Studio?")).toBeNull();
  });
  it("accepts the named party's own GSTIN, also by a shorter name", () => {
    expect(check([fact(sellerId)], evidence, "What is Harbour Paper's GSTIN?")?.answer.claims[0]?.text)
      .toBe("Harbour Paper Mills (seller) · GSTIN 07HARBR1234P1Z5");
    expect(identifierSubject("What is the manufacturer's GSTIN?")).toBeNull();
  });
});

describe("conflicting sources", () => {
  const first = item("v1", "Damage reports must be submitted within 14 calendar days after unloading.", { documentId: contract, section: "Damage" });
  const second = item("v2", "Damage reports must be submitted within 21 calendar days after unloading.", { documentId: policy, filename: "depot-policy.pdf", section: "Damage" });
  const question = "What is the deadline for damage reports?";
  it("labels a conflict and shows both statements when only one was selected", () => {
    const result = check([quote(first, first.text)], [first, second], question);
    expect(result?.answer).toMatchObject({ status: "conflict", claims: [
      { text: first.text, sources: [{ evidenceId: "v1" }] }, { text: second.text, sources: [{ evidenceId: "v2" }] },
    ] });
  });
  it("labels a conflict when both were selected", () => {
    expect(check([quote(first, first.text), quote(second, second.text)], [first, second], question)?.answer.status).toBe("conflict");
  });
  it("does not treat a qualified exception as a conflict", () => {
    const exception = item("v3", "For hazardous cargo, damage reports must be submitted within 3 calendar days after unloading.", { documentId: policy, section: "Damage" });
    expect(check([quote(first, first.text)], [first, exception], question)?.answer.status).toBe("answered");
  });
  it("does not treat different units or headings as a conflict", () => {
    const business = item("v4", "Damage reports must be submitted within 10 business days after unloading.", { documentId: policy, section: "Damage" });
    expect(check([quote(first, first.text)], [first, business], question)?.answer.status).toBe("answered");
    expect(check([quote(first, first.text)], [first, { ...second, section: "Archived 2024 terms" }], question)?.answer.status).toBe("answered");
  });
  it("does not treat an identified amendment as a conflict", () => {
    const amended = item("v5", "Damage reports must be submitted within 21 calendar days after unloading. This clause replaces clause 4 of the 2024 terms.", { documentId: policy, section: "Damage" });
    expect(check([quote(first, first.text)], [first, amended], question)?.answer.status).toBe("answered");
  });
  it("does not treat several registrations under one name as a conflict", () => {
    const ids = ["27LANTN0001A1Z1", "29LANTN0001A1Z2"].map((value, index) => item("reg" + index, "GSTIN " + value, { kind: "text",
      fact: { kind: "identifier", role: "registrant", name: "Lantern Studio", value, review: false } }));
    expect(check([fact(ids[0]!)], ids, "What is Lantern Studio's GSTIN?")).toBeNull();
    expect(check([fact(ids[0]!)], ids, "Is 27LANTN0001A1Z1 the GSTIN of Lantern Studio?")?.answer.status).toBe("answered");
  });
});

describe("caching", () => {
  const snapshot = { version: "1", scope: "scope", ready: 2, failed: 0, processing: 0 };
  const candidates = [general, specific, disputes].map((evidence): Candidate => ({ ...evidence, score: 1, bridge: false }));
  function deps(selections: unknown[]) {
    return {
      open: vi.fn<ChatDependencies["open"]>().mockResolvedValue({ snapshot, evidence: null, answer: null }),
      retrieve: vi.fn<ChatDependencies["retrieve"]>().mockResolvedValue(candidates),
      generate: vi.fn<ChatDependencies["generate"]>().mockResolvedValue({ value: { selections } }),
      finish: vi.fn<ChatDependencies["finish"]>().mockImplementation(async (_snapshot, result) =>
        ({ id: contract, question: "q", documentId: null, createdAt: "", result })),
    };
  }
  it("caches no answer for a refused selection, but keeps the retrieval", async () => {
    const run = deps([quote(general, generalRule)]);
    expect((await runChat(frozenQuestion, run))?.result).toMatchObject({ status: "unavailable", unavailable: "unverified", answer: null });
    expect(run.finish.mock.calls[0]?.[2]).not.toBeNull();
    expect(run.finish.mock.calls[0]?.at(-1)).toBeNull();
  });
  it("stamps results with the new answer version", async () => {
    const run = deps([quote(specific, specificRule)]);
    expect((await runChat(frozenQuestion, run))?.result).toMatchObject({ status: "answered", answerVersion: ANSWER_VERSION });
    expect(ANSWER_VERSION).toBe("source-bound-4");
  });
});
