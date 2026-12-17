// Two original synthetic policy copies that disagree, for the retrieval benchmark's conflict questions. Same heading,
// same wording, different numbers, and neither says it replaces the other.
import { makePdf, type Placed } from "../../tests/pdf";

const page = (issued: string, days: number) => {
  const text: Placed[] = [
    { x: 72, y: 70, text: "Expense Reimbursement Policy", size: 16 },
    { x: 72, y: 92, text: `Issued by the Finance Office of Saffron Leaf Restaurants Private Limited on ${issued}.`, size: 9 },
    { x: 72, y: 130, text: "2. Eligible expenses", size: 13 },
    { x: 72, y: 154, text: "2.1 Travel, meals with suppliers and kitchen tools bought for work are eligible." },
    { x: 72, y: 190, text: "3. Claim deadlines", size: 13 },
    { x: 72, y: 214, text: `3.1 Expense claims must be submitted within ${days} days after the expense is incurred.` },
    { x: 72, y: 234, text: "3.2 Claims must include an itemised receipt." },
  ];
  return makePdf([{ text }]);
};

export function conflictFixtures(): Record<string, Buffer> {
  return { "u7a-expense-policy.pdf": page("1 June 2026", 30), "u7b-expense-policy-branch-copy.pdf": page("1 June 2026", 45) };
}
