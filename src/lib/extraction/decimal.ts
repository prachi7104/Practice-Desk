// Money as whole numbers of the smallest unit. JavaScript numbers cannot hold 0.1, so they are never used here.

export type Decimal = { units: bigint; scale: number };

const CURRENCY = /^(?:[A-Z]{3}|Rs\.?|[₹$€£])\s*|\s*(?:[A-Z]{3}|[₹$€£])$/g;

/**
 * Reads a printed number: "1,23,456.00", "(94.00)", "-94.00", "94.00-", "INR 300", "1.234,56". Returns a plain
 * decimal string with the printed number of decimals, or null if the text is anything other than one number.
 */
export function readNumber(text: string | null | undefined): string | null {
  if (!text) return null;
  let body = text.trim().replace(/−/g, "-").replace(/^([-+(]*)\s*(?:[A-Z]{3}|Rs\.?|[₹$€£])\s*/, "$1").replace(CURRENCY, "").replace(/\/-$/, "").trim();
  const negative = /^\(.*\)$/.test(body) || /^-/.test(body) || /-$/.test(body);
  body = body.replace(/^[-+(]+\s*|[-)]+$/g, "").trim();
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(body) || /^\d+,\d{1,2}$/.test(body)) body = body.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(?:,\d{2,3})+(?:\.\d+)?$/.test(body) || /^\d{1,3}(?: \d{3})+(?:\.\d+)?$/.test(body)) body = body.replace(/[, ]/g, "");
  if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(body)) return null;
  return (negative && /[1-9]/.test(body) ? "-" : "") + body;
}

export function decimal(value: string): Decimal {
  const [whole = "0", fraction = ""] = value.split(".");
  return { units: BigInt(whole.replace("-", "") + fraction) * (value.startsWith("-") ? -1n : 1n), scale: fraction.length };
}

const at = ({ units, scale }: Decimal, wanted: number) => units * 10n ** BigInt(wanted - scale);
export function add(...values: Decimal[]): Decimal {
  const scale = Math.max(0, ...values.map((value) => value.scale));
  return { units: values.reduce((sum, value) => sum + at(value, scale), 0n), scale };
}
export const negate = ({ units, scale }: Decimal): Decimal => ({ units: -units, scale });
export const multiply = (a: Decimal, b: Decimal): Decimal => ({ units: a.units * b.units, scale: a.scale + b.scale });
export const magnitude = ({ units, scale }: Decimal): Decimal => ({ units: units < 0n ? -units : units, scale });
export function compare(a: Decimal, b: Decimal) {
  const scale = Math.max(a.scale, b.scale);
  const [x, y] = [at(a, scale), at(b, scale)];
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Writes a value with two decimals, rounding halves away from zero as invoices do. */
export function money(value: Decimal, places = 2): string {
  const { units, scale } = magnitude(value);
  let rounded = units;
  if (scale > places) {
    const step = 10n ** BigInt(scale - places);
    rounded = (units + step / 2n) / step;
  } else rounded = units * 10n ** BigInt(places - scale);
  const digits = rounded.toString().padStart(places + 1, "0");
  return `${value.units < 0n && rounded > 0n ? "-" : ""}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}
