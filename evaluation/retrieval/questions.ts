// Questions for the retrieval benchmark, written before any result was seen. "tuning" questions may be looked at
// while changing the ranker or the answer rules; "held-out" questions are only scored, never used to tune.
// Gold evidence is a file, a page and a short text that the cited evidence must contain. An empty gold list means
// the documents do not answer the question, so the right outcome is no answer.
import { money, registerRows } from "../unfamiliar/documents";

export type Gold = { file: string; page: number; text: string };
export type Question = {
  id: string; split: "tuning" | "held-out" | "held-out-2"; kind: string; question: string;
  workspace: "bench" | "juniper" | "meridian" | "cedar"; actor?: "ownerA" | "ownerB"; scope?: string; gold: Gold[];
};

const register = registerRows();
const row = register[20]!;
const firstOf = (name: string) => register.find(({ cells }) => cells[1] === name)!;
const sundial = firstOf("Sundial Gas Agency");

const U1 = "u1-ceramics-invoice.pdf", U3 = "u3-purchase-register.pdf", U4 = "u4-services-agreement.pdf", U5 = "u5-credit-note.pdf";
const U6A = "u6a-distributor-invoice.pdf", U6B = "u6b-manufacturer-registration.pdf", U2 = "u2-scanned-invoice.jpg";
const U7A = "u7a-expense-policy.pdf", U7B = "u7b-expense-policy-branch-copy.pdf";

export const QUESTIONS: Question[] = [
  // Exact wording and identifiers
  { id: "B01", split: "held-out", kind: "exact", workspace: "bench", question: "What is the GSTIN of Larkspur Ceramics Private Limited?", gold: [{ file: U1, page: 1, text: "29AAKCL4821Q1Z7" }] },
  { id: "B02", split: "tuning", kind: "exact", workspace: "bench", question: "What is the amount payable on bill LCR-2231?", gold: [{ file: U1, page: 1, text: "38696.92" }] },
  { id: "B03", split: "held-out", kind: "exact", workspace: "bench", question: `What is the bill total for bill ${row.cells[3]}?`, gold: [{ file: U3, page: row.page, text: money(Number(row.cells[9]!.replaceAll(",", ""))).replaceAll(",", "") }] },
  { id: "B04", split: "tuning", kind: "exact", workspace: "bench", question: "What GSTIN does Sundial Gas Agency have?", gold: [{ file: U3, page: sundial.page, text: "29AAPFS5581E1ZD" }] },
  // Paraphrases and little shared vocabulary
  { id: "B05", split: "held-out", kind: "paraphrase", workspace: "bench", question: "How much does Tamarind Hotels owe for the ceramics bill?", gold: [{ file: U1, page: 1, text: "38696.92" }] },
  { id: "B06", split: "held-out", kind: "paraphrase", workspace: "bench", question: "Where should the ceramics order be delivered?", gold: [{ file: U1, page: 1, text: "Kochi Kitchen Store" }] },
  { id: "B07", split: "tuning", kind: "low-overlap", workspace: "bench", question: "How long do we have to complain about broken goods after they arrive?", gold: [{ file: U4, page: 2, text: "5 Business Days" }] },
  { id: "B08", split: "held-out", kind: "low-overlap", workspace: "bench", question: "What is the time limit for disputing a bill from the cold store?", gold: [{ file: U4, page: 1, text: "within 15 days of the invoice date" }] },
  // Agreement: late pages, general rules and their overrides, negation, unrelated deadlines
  { id: "B09", split: "held-out", kind: "late-page", workspace: "bench", question: "How quickly must damage to frozen seafood be reported?", gold: [{ file: U4, page: 3, text: "within 24 hours after delivery" }] },
  { id: "B10", split: "tuning", kind: "general-rule", workspace: "bench", question: "What is the deadline for reporting damage to delivered goods?", gold: [{ file: U4, page: 2, text: "within 5 Business Days after delivery" }] },
  { id: "B11", split: "held-out", kind: "override", workspace: "bench", question: "What is the deadline to report damage to frozen seafood deliveries?", gold: [{ file: U4, page: 3, text: "within 24 hours after delivery" }] },
  { id: "B12", split: "held-out", kind: "negation", workspace: "bench", question: "Does the customer need to give notice of short delivery delays?", gold: [{ file: U4, page: 2, text: "not required to give notice" }] },
  { id: "B13", split: "held-out", kind: "negation", workspace: "bench", question: "Is the provider liable for goods packed by the customer?", gold: [{ file: U4, page: 2, text: "does not accept liability" }] },
  { id: "B14", split: "held-out", kind: "unrelated-deadline", workspace: "bench", question: "Within how many days must an invoice dispute be raised?", gold: [{ file: U4, page: 1, text: "within 15 days of the invoice date" }] },
  { id: "B15", split: "tuning", kind: "unrelated-deadline", workspace: "bench", question: "When are invoices payable under the cold storage agreement?", gold: [{ file: U4, page: 1, text: "within 30 days of the invoice date" }] },
  // Credit note and the invoice it corrects
  { id: "B16", split: "held-out", kind: "reference", workspace: "bench", question: "Which bill does credit note LCR-CN-0917 correct?", gold: [{ file: U5, page: 1, text: "LCR-2231" }] },
  { id: "B17", split: "held-out", kind: "exact", workspace: "bench", question: "What is the credit amount on credit note LCR-CN-0917?", gold: [{ file: U5, page: 1, text: "3639.12" }] },
  // Entities: seller, manufacturer, buyer, registrations
  { id: "B18", split: "held-out", kind: "entity", workspace: "bench", question: "Who is the manufacturer of the pumps on invoice BW-5520?", gold: [{ file: U6A, page: 1, text: "Halcyon Pumps Limited" }] },
  { id: "B19", split: "tuning", kind: "entity", workspace: "bench", question: "Who is the seller on invoice BW-5520?", gold: [{ file: U6A, page: 1, text: "Brightwater Industrial Distributors" }] },
  { id: "B20", split: "held-out", kind: "entity", workspace: "bench", question: "What is the GSTIN of the buyer on invoice BW-5520?", gold: [{ file: U6A, page: 1, text: "29AABCO7781P1ZK" }] },
  { id: "B21", split: "held-out", kind: "entity", workspace: "bench", question: "What is the manufacturer's GSTIN for the pumps on invoice BW-5520?", gold: [{ file: U6B, page: 1, text: "33AAACH4410L1Z3" }] },
  { id: "B22", split: "held-out", kind: "entity", workspace: "bench", question: "Who issued invoice BW-5520?", gold: [{ file: U6A, page: 1, text: "Brightwater Industrial Distributors" }] },
  { id: "B23", split: "held-out", kind: "scan", workspace: "bench", question: "Who is the seller on the Pebblecrest invoice for Marlow & Dunn Architects?", gold: [{ file: U2, page: 1, text: "Pebblecrest Office Supplies" }] },
  // Conflicting copies
  { id: "B24", split: "held-out", kind: "conflict", workspace: "bench", question: "How many days do staff have to submit expense claims?", gold: [{ file: U7A, page: 1, text: "within 30 days" }, { file: U7B, page: 1, text: "within 45 days" }] },
  // Several documents
  { id: "B25", split: "held-out", kind: "multi-document", workspace: "bench", question: "Which documents mention Tamarind Hotels LLP?", gold: [{ file: U1, page: 1, text: "Tamarind Hotels LLP" }, { file: U5, page: 1, text: "Tamarind Hotels LLP" }] },
  // One document chosen
  { id: "B26", split: "held-out", kind: "scoped", workspace: "bench", scope: U5, question: "Who is the buyer?", gold: [{ file: U5, page: 1, text: "Tamarind Hotels LLP" }] },
  // Not answerable, or built on a wrong assumption
  { id: "B27", split: "held-out", kind: "unsupported", workspace: "bench", question: "What is Larkspur Ceramics' bank account number?", gold: [] },
  { id: "B28", split: "tuning", kind: "unsupported", workspace: "bench", question: "Who signed the cold storage agreement for the Customer?", gold: [] },
  { id: "B29", split: "held-out", kind: "unsupported", workspace: "bench", question: "What was Brightwater Industrial Distributors' annual revenue?", gold: [] },
  { id: "B30", split: "held-out", kind: "wrong-assumption", workspace: "bench", question: "Why was invoice BW-5520 cancelled?", gold: [] },
  { id: "B31", split: "held-out", kind: "wrong-assumption", workspace: "bench", question: "What penalty applies for late payment under clause 3.1?", gold: [] },
  // Another client of the same practice holds the answer: this client must not show it
  { id: "B32", split: "held-out", kind: "isolation", workspace: "bench", question: "Who is the seller on invoice NST-441?", gold: [] },
  // Second held-out set, written after the first held-out run had informed changes to the answer checks
  { id: "B33", split: "held-out-2", kind: "entity", workspace: "bench", question: "Who issued credit note LCR-CN-0917?", gold: [{ file: U5, page: 1, text: "Larkspur Ceramics Private Limited" }] },
  { id: "B34", split: "held-out-2", kind: "entity", workspace: "bench", question: "What is the GSTIN of the seller on bill LCR-2231?", gold: [{ file: U1, page: 1, text: "29AAKCL4821Q1Z7" }] },
  { id: "B35", split: "held-out-2", kind: "late-clause", workspace: "bench", question: "Under clause 5.1, how much notice is needed to end the agreement?", gold: [{ file: U4, page: 2, text: "60 days written notice" }] },
  { id: "B36", split: "held-out-2", kind: "scan", workspace: "bench", question: "Who is the buyer on invoice PCS-7714?", gold: [{ file: U2, page: 1, text: "Marlow & Dunn Architects" }] },
  { id: "B37", split: "held-out-2", kind: "exact", workspace: "bench", question: "What is the invoice total of BW-5520?", gold: [{ file: U6A, page: 1, text: "46374.00" }] },
  { id: "B38", split: "held-out-2", kind: "reference", workspace: "bench", question: "Which invoice does credit note LCR-CN-0917 refer to?", gold: [{ file: U5, page: 1, text: "LCR-2231" }] },
  { id: "B39", split: "held-out-2", kind: "unsupported", workspace: "bench", question: "What is the due date of bill LCR-2231?", gold: [] },
  { id: "B40", split: "held-out-2", kind: "isolation", workspace: "bench", question: "What is the invoice total of RM-071?", gold: [] },
  { id: "B41", split: "held-out-2", kind: "wrong-assumption", workspace: "bench", question: "Why did Halcyon Pumps refund invoice BW-5520?", gold: [] },
  { id: "B42", split: "held-out-2", kind: "negation", workspace: "bench", question: "Will the provider accept liability for goods the customer packed itself?", gold: [{ file: U4, page: 2, text: "does not accept liability" }] },
  // The supplied fixtures, already processed in the local stack's demo clients
  { id: "F01", split: "tuning", kind: "entity", workspace: "juniper", question: "Who is the seller on invoice NST-441?", gold: [{ file: "Steel tax invoice.pdf", page: 1, text: "Northforge Steelworks" }] },
  { id: "F02", split: "held-out", kind: "entity", workspace: "meridian", question: "Who manufactured the steel on invoice RM-071?", gold: [{ file: "Steel distributor invoice.pdf", page: 1, text: "Arcbeam Rolling Works" }] },
  { id: "F03", split: "tuning", kind: "late-page", workspace: "cedar", actor: "ownerB", question: "How long does Cedar have to file a claim if a cold-chain delivery arrives late?", gold: [{ file: "Vendor service agreement.pdf", page: 13, text: "14 calendar days" }] },
  { id: "F04", split: "held-out", kind: "paraphrase", workspace: "cedar", actor: "ownerB", question: "If a refrigerated shipment is delayed, what is the window to ask for compensation?", gold: [{ file: "Vendor service agreement.pdf", page: 13, text: "14 calendar days" }] },
];
