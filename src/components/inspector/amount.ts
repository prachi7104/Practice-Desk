/** Display-only grouping for an exact decimal string. Keeps its precision; JSON export keeps the raw value. */
export function amount(value: string | undefined, currency: string | null | undefined) {
  if (value === undefined) return "Not stated";
  if (!/^-?\d+(\.\d+)?$/.test(value)) return value;
  const digits = value.split(".")[1]?.length ?? 0;
  const code = currency?.trim().toUpperCase();
  const iso = !!code && /^[A-Z]{3}$/.test(code);
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en", {
      ...(iso ? { style: "currency", currency: code } : {}),
      minimumFractionDigits: digits, maximumFractionDigits: digits,
    }).format(value as unknown as number); // a string keeps exact decimal precision
  } catch {
    return value;
  }
}
