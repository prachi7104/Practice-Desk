// Questions that ask for several things, and the one corrected selection. All names and numbers are synthetic and
// appear in no fixture.
import { describe, expect, it, vi } from "vitest";
import { deterministicSelection } from "@/lib/answers/deterministic";
import { correction, validateAnswer, verifiedParts } from "@/lib/answers/grounding";
import { runChat, type ChatDependencies } from "@/lib/chat/workflow";
import type { Candidate, Evidence } from "@/lib/retrieval/evidence";

const invoice = "2f7a2c3e-0000-4000-8000-000000000001", certificate = "2f7a2c3e-0000-4000-8000-000000000002", other = "2f7a2c3e-0000-4000-8000-000000000003";
type Fact = NonNullable<Evidence["fact"]>;
const base = { generation: 1, page: 1, lineStart: 1, lineEnd: 1, box: null, approx: false, section: null, context: null };
const fact = (id: string, documentId: string, kind: Fact["kind"], role: string, value: string, name: string | null = null, review = false): Evidence =>
  ({ ...base, id, documentId, filename: documentId + ".pdf", kind: "fact", text: `${role}: ${value}`, fact: { kind, role, name, value, review } });
const text = (id: string, documentId: string, kind: Evidence["kind"], value: string, section: string | null = null): Evidence =>
  ({ ...base, id, documentId, filename: documentId + ".pdf", kind, section, text: value, fact: null });

const number = fact("n", invoice, "reference", "invoice number", "HB-88");
const seller = fact("s", invoice, "party", "seller", "Larkfield Traders");
const maker = fact("m", invoice, "party", "manufacturer", "Osprey Castings");
const total = fact("t", invoice, "amount", "Grand total", "4,720.00");
const registered = fact("r", certificate, "identifier", "registrant", "24AABCO5521K1Z3", "Osprey Castings");
const sellerGstin = fact("sg", invoice, "identifier", "seller", "27AACCL9034M1Z8", "Larkfield Traders");
const note = text("h", invoice, "annotation", "Two crates short, call depot");
const all = [number, seller, maker, total, registered, sellerGstin, note];
const pick = (item: Evidence, roleEvidenceId: string | null = null) => ({ kind: "fact" as const, evidenceId: item.id, wording: null, roleEvidenceId });
const quote = (item: Evidence, wording = item.text) => ({ kind: "excerpt" as const, evidenceId: item.id, wording, roleEvidenceId: null });
const threeParts = "Who sold the castings on invoice HB-88, who manufactured them, and what is the manufacturer's GSTIN?";
const noteAndTotal = "What does the handwritten note on invoice HB-88 say, and what is its total?";
const fromFacts = (question: string, items = all) => {
  const selection = deterministicSelection(question, items);
  return selection && validateAnswer(selection, items, question)?.answer;
};

describe("several things asked about one named document", () => {
  it("are each answered from their own field, the GSTIN through the registration of exactly that manufacturer", () => {
    const answer = fromFacts(threeParts);
    expect(answer).toMatchObject({ status: "answered", uncertainty: null });
    expect(answer?.claims.map((claim) => claim.text)).toEqual(["seller · Larkfield Traders", "manufacturer · Osprey Castings", "Osprey Castings (manufacturer) · GSTIN 24AABCO5521K1Z3"]);
    expect(answer?.claims[2]?.sources.map((source) => source.evidenceId)).toEqual(["m", "r"]);
  });
  it("stay for review when one of them is a handwritten note", () => {
    const answer = fromFacts(noteAndTotal);
    expect(answer).toMatchObject({ status: "partial", uncertainty: "review_required" });
    expect(answer?.missing).toBeUndefined();
    expect(answer?.claims.map((claim) => claim.text)).toEqual(["Two crates short, call depot", "Grand total · 4,720.00"]);
  });
  it("are left to the model when the registration is for another name, is ambiguous, or needs review", () => {
    const rest = all.filter((item) => item !== registered);
    expect(fromFacts(threeParts, rest)).toBeNull();
    expect(fromFacts(threeParts, [...rest, { ...registered, fact: { ...registered.fact!, name: "Osprey Castings Exports" } }])).toBeNull();
    expect(fromFacts(threeParts, [...all, fact("r2", other, "identifier", "registrant", "29AABCO5521K1Z9", "Osprey Castings")])).toBeNull();
    expect(fromFacts(threeParts, [...rest, { ...registered, fact: { ...registered.fact!, review: true } }])).toBeNull();
  });
  it("are left to the model when a clause is not understood or is about something else", () => {
    for (const question of [
      "Who sold the castings on invoice HB-88, and why were they late?",
      "Who sold the castings on invoice HB-88, and when were they delivered?",
      "Who is the seller on invoice HB-88, and what is the total of invoice ZQ-12?",
      "Who is the seller on invoice HB-88, and what is the total of invoice 1042?",
      "Who is the seller on invoice HB-88, and what is the total on the Larkfield credit note?",
      "Who is the seller on invoice HB-88, and what is the total on the credit note?",
      "What is the total of invoice HB-88, and what is the total weight?",
    ]) expect(deterministicSelection(question, all), question).toBeNull();
  });
  it("are not answered when the named number is printed nowhere, even by a near match", () => {
    expect(deterministicSelection("What does the handwritten note on invoice HD-88 say, and what is its total?", all)).toBeNull();
    expect(validateAnswer({ selections: [pick(total)] }, all, "What does the handwritten note on invoice HD-88 say, and what is its total?")).toBeNull();
  });
  it("take no part from a document that does not print the named number", () => {
    // For example, a scan whose own number was misread. Its note and total may belong to another invoice.
    const question = "What does the handwritten note on invoice HD-88 say, and what is its total?";
    const value = { selections: [quote(note), pick(total)] };
    expect(validateAnswer({ selections: [quote(note)] }, all, question)).toBeNull();
    expect(verifiedParts(value, all, question)).toBeNull();
    expect(correction(value, all, question)).toBeNull();
  });
  it("are answered for one opened document without naming its number", () => {
    const question = "What does the handwritten note on this invoice say, and what is its total?";
    expect(deterministicSelection(question, all)).toBeNull();
    expect(deterministicSelection(question, all, invoice)?.selections.map(({ evidenceId }) => evidenceId)).toEqual(["h", "t"]);
  });
  it("do not choose between two notes, or quote an unreadable one", () => {
    expect(deterministicSelection(noteAndTotal, [...all, text("h2", invoice, "annotation", "Paid")])).toBeNull();
    expect(deterministicSelection(noteAndTotal, [...all.filter((item) => item !== note), text("h3", invoice, "annotation", "[illegible] depot")])).toBeNull();
  });
});

describe("an answer to only some of the parts", () => {
  it("is partial, names what is missing and is not cached", () => {
    const result = validateAnswer({ selections: [pick(seller), pick(maker)] }, all, threeParts);
    expect(result?.answer).toMatchObject({ status: "partial", uncertainty: "missing_evidence", missing: ["GSTIN of the manufacturer"] });
    expect(result?.cacheable).toBe(false);
    expect(validateAnswer({ selections: [quote(note)] }, all, noteAndTotal)?.answer).toMatchObject({ status: "partial", uncertainty: "review_required", missing: ["total"] });
    expect(validateAnswer({ selections: [pick(total)] }, all, noteAndTotal)?.answer).toMatchObject({ status: "partial", missing: ["handwritten note"] });
  });
  it("keeps the verified parts and never the refused one", () => {
    // The seller's GSTIN is not the manufacturer's, and an invented note is not in the evidence.
    const wrongParty = { selections: [pick(seller), pick(maker), pick(sellerGstin, "m")] };
    expect(validateAnswer(wrongParty, all, threeParts)).toBeNull();
    const kept = verifiedParts(wrongParty, all, threeParts);
    expect(kept).toMatchObject({ status: "partial", missing: ["GSTIN of the manufacturer"] });
    expect(JSON.stringify(kept)).not.toContain("27AACCL9034M1Z8");
    const invented = verifiedParts({ selections: [quote(note, "Paid in full"), pick(total)] }, all, noteAndTotal);
    expect(invented).toMatchObject({ status: "partial", missing: ["handwritten note"] });
    expect(invented?.claims).toHaveLength(1);
  });
  it("is not offered for a question about one thing, or when nothing was verified", () => {
    expect(verifiedParts({ selections: [pick(seller), pick(maker)] }, all, "Who is the seller on invoice HB-88?")).toBeNull();
    expect(verifiedParts({ selections: [pick(sellerGstin, "m")] }, all, threeParts)).toBeNull();
  });
});

describe("one corrected selection", () => {
  const clause = text("c", other, "clause", "A remedy request for a chilled consignment must arrive within 9 calendar days. Photographs are optional.", "4. Chilled goods");
  const window = "How long is the window to ask for compensation on a chilled consignment?";
  const right = { selections: [quote(clause, "A remedy request for a chilled consignment must arrive within 9 calendar days.")] };
  const cut = { selections: [quote(clause, "must arrive within 9 calendar days")] };
  const snapshot = { version: "1", scope: "scope", ready: 1, failed: 0, processing: 0 };
  function run(question: string, items: Evidence[], ...values: Awaited<ReturnType<ChatDependencies["generate"]>>[]) {
    const generate = vi.fn<ChatDependencies["generate"]>();
    values.forEach((value) => generate.mockResolvedValueOnce(value));
    const finish = vi.fn<ChatDependencies["finish"]>().mockImplementation(async (_snapshot, result) => ({ id: other, question, documentId: null, createdAt: "", result }));
    const deps: ChatDependencies = { open: async () => ({ snapshot, evidence: null, answer: null }),
      retrieve: async () => items.map((item): Candidate => ({ ...item, score: 1, bridge: false })), generate, finish };
    return { generate, finish, result: runChat(question, deps).then((message) => message!.result!) };
  }
  it("is asked for with the reason, and then passes the same checks", async () => {
    const { generate, finish, result } = run(window, [clause], { value: cut }, { value: right });
    expect(await result).toMatchObject({ status: "answered", generation: "fresh" });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1]?.[2]).toEqual([{ evidenceId: "c", problem: expect.stringContaining("whole listed excerpt") }]);
    expect(finish.mock.calls[0]?.at(-1)).not.toBeNull();
  });
  it("is asked for once only, and the answer stays withheld", async () => {
    const { generate, finish, result } = run(window, [clause], { value: cut }, { value: cut });
    expect(await result).toMatchObject({ status: "unavailable", unavailable: "unverified", answer: null });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(finish.mock.calls[0]?.at(-1)).toBeNull();
  });
  it("is not asked for when the model found nothing or chose something that is not an answer", async () => {
    const question = "What is Larkfield Traders' bank account number?";
    for (const value of [{ selections: [] }, { selections: [pick(seller)] }, { selections: [quote(clause, "The account number is 55120098.")] }]) {
      const { generate, result } = run(question, [seller, clause], { value });
      expect(await result).toMatchObject({ status: "unavailable", unavailable: "unverified" });
      expect(generate).toHaveBeenCalledTimes(1);
      expect(correction(value, [seller, clause], question)).toBeNull();
    }
  });
  it("leaves the verified parts, uncached, when the second attempt fails too", async () => {
    const items = all.filter((item) => item !== registered); // so the fields alone cannot answer
    const wrong = { value: { selections: [pick(seller), pick(maker), pick(sellerGstin, "m")] } };
    for (const second of [wrong, { unavailable: "provider" as const }]) {
      const { generate, finish, result } = run(threeParts, items, wrong, second);
      expect(await result).toMatchObject({ status: "partial", unavailable: null, answer: { missing: ["GSTIN of the manufacturer"] } });
      expect(generate).toHaveBeenCalledTimes(2);
      expect(finish.mock.calls[0]?.at(-1)).toBeNull();
    }
  });
  it("is never needed when the fields answer every part", async () => {
    const { generate, result } = run(threeParts, all);
    expect(await result).toMatchObject({ status: "answered", generation: "deterministic" });
    expect(generate).not.toHaveBeenCalled();
  });
});
