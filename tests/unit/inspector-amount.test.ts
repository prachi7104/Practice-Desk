import { describe, expect, it } from "vitest";
import { amount } from "@/components/inspector/amount";

describe("warning amounts", () => {
  it("groups an exact decimal string in the document's currency without changing its precision", () => {
    expect(amount("273877.48", "INR")).toBe("₹2,73,877.48");
    expect(amount("75.00", "inr")).toBe("₹75.00");
    expect(amount("-1234567.5", "USD")).toBe("-$1,234,567.5");
  });
  it("keeps precision beyond what a float can hold", () => {
    expect(amount("12345678901234567.89", null)).toBe("12,345,678,901,234,567.89");
  });
  it("falls back to plain grouping or the raw text, and says when nothing was stated", () => {
    expect(amount("1000", "Rupees")).toBe("1,000");
    expect(amount("1,000.00 approx", "INR")).toBe("1,000.00 approx");
    expect(amount(undefined, "INR")).toBe("Not stated");
  });
});
