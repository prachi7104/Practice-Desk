// General accounting words and formats. Adding a synonym here is how to teach the rules a new layout; no vendor,
// amount or document number belongs in this file.
import type { RegisterRole, Role, Total } from "./schema";

const PARTY: [Role, RegExp][] = [
  ["seller", /\b(?:supplier|seller|vendor|(?:billed|sold|issued|invoiced?) (?:from|by)|bill from|service provider)\b|^from$/i],
  ["buyer", /\b(?:buyer|customer|(?:bill(?:ed)?|sold|invoiced?|issued) to|purchaser|recipient)\b|^(?:to|client)$/i],
  ["consignee", /\b(?:consignee|(?:ship(?:ped)?|deliver(?:ed|y)?) to|delivery address)\b/i],
  ["manufacturer", /\b(?:manufacturer|manufactured by|made by|maker)\b/i],
  ["registrant", /\b(?:registrant|taxpayer|registered person)\b/i],
];
/** Roles a heading or label names. "Bill to / Ship to" names two. */
export const partyRoles = (label: string): Role[] => (/\b(?:location|address ref|ref|reference|email|phone|date|no|number|code|series)\b/i.test(label) ? [] : PARTY.filter(([, words]) => words.test(label)).map(([role]) => role));

export const NAME_LABEL = /^(?:(?:legal|company|business|party|registered|firm|customer|buyer|supplier|seller) )?name$|^m\/s\.?$/i;
export const GSTIN_LABEL = /\bgst ?in\b|\bgst (?:no|number|reg(?:istration)?|id)\b/i;
/** The official format: state code, PAN, entity digit, Z, check character. */
export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;

export const NUMBER_LABEL = /^(?:(?:tax |proforma |commercial |sales )?invoice|bill|document|doc\.?|credit (?:note|memo)|voucher)\s*(?:no\.?|number|num\.?|id|#)\s*\.?$/i;
export const INVOICE_TITLE = /^(?:(?:tax|proforma|commercial|sales)\s+)?(?:invoice|bill|credit (?:note|memo))\s*(?:no\.?|number|#|:|-)?\s*([A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]*)$/i;
export const DATE_LABEL = /^(?:(?:tax )?(?:invoice|bill|document|doc\.?|issue|credit note|credit memo)\s+)?dated?(?: of (?:issue|invoice))?$|^issued(?: on)?$/i;
export const ORIGINAL_LABEL = /\boriginal (?:tax )?(?:invoice|bill)\b|\bagainst (?:invoice|bill)\b|\binvoice (?:ref(?:erence)?|being corrected)\b/i;
export const REFERENCE_LABEL = /\b(?:p\.?o\.?|purchase order|order (?:no|number|ref)|delivery note|challan|contract|agreement|ack|shipment|case|incident|reference|ref|notice)\b/i;

/** A printed "Subtotal" names the same thing as "Net taxable value". Only the page's own subtotal is different. */
const TOTALS: [Total["kind"], RegExp][] = [
  ["page_subtotal", /\bpage\s+(?:sub[- ]?)?total\b|\b(?:carried|brought) (?:forward|over)\b|\bb\/f\b|\bc\/f\b/i],
  ["rounding", /\bround(?:ed|ing)?(?:[ -]?off)?\b/i],
  ["discount", /\b(?:discount|rebate|less)\b/i],
  ["net", /\bsub[- ]?total\b|\bnet (?:taxable|amount|value|total)\b|\btaxable (?:value|amount|total)\b|\btotal (?:before|excluding|excl\.?|ex\.?) (?:tax|gst|vat)\b|\bassessable value\b|\bvalue of (?:taxable )?supply\b|^net$/i],
  ["total", /\b(?:grand|invoice|printed|overall|final) total\b|\btotal (?:amount|due|payable|value|invoice|including|incl|inr|usd|eur|gbp)\b|\bamount (?:due|payable)\b|\bbalance (?:due|payable)\b|\bcredit (?:amount|total)\b|\btotal credit\b|^total$|^net payable$/i],
  ["tax", /\b(?:igst|cgst|sgst|utgst|gst|vat|cess|tax)\b/i],
  ["charge", /\b(?:handling|freight|shipping|delivery|carriage|packing|packaging|insurance|transport(?:ation)?|postage|surcharge|charges?|fees?)\b/i],
];
export const totalKind = (label: string): Total["kind"] | null => TOTALS.find(([, words]) => words.test(label))?.[0] ?? null;
/** When a document prints several totals, the more definite wording wins. A balance may have payments taken off. */
export const totalRank = (label: string) => (/\bbalance\b/i.test(label) ? 1 : /^total$/i.test(label.trim()) ? 2 : 3);

export type ItemRole = "description" | "sku" | "hsn" | "quantity" | "unit" | "unitPrice" | "discount" | "taxRate" | "lineTax" | "amount" | "lineTotal" | "index";
const ITEM_COLUMNS: [ItemRole, RegExp][] = [
  ["index", /^(?:#|s\.?\s?(?:no|n|l)\.?(?:\s?no\.?)?|sr\.?\s?(?:no\.?)?|line|no\.?|item (?:no\.?|#))$/i],
  ["hsn", /\b(?:hsn|sac)\b/i],
  ["sku", /\b(?:sku|(?:item|product|part|stock|material) (?:code|no\.?|number|ref)|code|part)\b/i],
  ["discount", /\bdisc(?:ount)?\b/i],
  ["quantity", /\b(?:qty|quantity|qnty|hours|hrs|days|nos|pcs)\b/i],
  ["unitPrice", /\b(?:unit (?:price|cost|rate|value)|price|rate|cost|mrp)\b/i],
  ["unit", /^(?:unit|units|uom|per|u\/m)$/i],
  ["amount", /\b(?:taxable|net)\b/i],
  ["lineTotal", /\b(?:total|gross|amount|value)\b/i],
  ["taxRate", /\b(?:gst|igst|cgst|sgst|vat|tax)\b/i],
  ["description", /\b(?:description|particulars|items?|goods|products?|services?|details|work|narration)\b/i],
];
export function itemRoles(columns: string[]): (ItemRole | null)[] {
  const roles = columns.map((name) => ITEM_COLUMNS.find(([role, words]) => words.test(name) && !(role === "unitPrice" && /\b(?:tax|gst|vat)\b/i.test(name)))?.[0] ?? (/\b(?:tax|gst|vat) rate\b/i.test(name) ? "taxRate" : null));
  // Beside a column of descriptions, "Item" holds a code.
  const described = columns.findIndex((name) => /\b(?:description|particulars|narration|details)\b/i.test(name));
  if (described !== -1 && roles[described] === "description") roles.forEach((role, at) => { if (role === "description" && at !== described) roles[at] = roles.includes("sku") ? null : "sku"; });
  // "Total" is the line's amount unless a column before tax is there as well.
  if (!roles.includes("amount") && roles.includes("lineTotal")) roles[roles.lastIndexOf("lineTotal")] = "amount";
  return roles.map((role, at) => (role && roles.indexOf(role) !== at ? null : role));
}

const REGISTER_COLUMNS: [RegisterRole, RegExp][] = [
  ["index", /^(?:#|s\.?\s?(?:no|n|l)\.?(?:\s?no\.?)?|sr\.?\s?(?:no\.?)?)$/i],
  ["gstin", /\bgst ?in\b|\buin\b/i],
  ["section", /\bsection\b/i],
  ["period", /\bperiod\b|\bmonth\b/i],
  ["counterparty", /\b(?:counter ?party|party|customer|receiver|recipient|supplier|buyer|trade name|legal name)\b/i],
  ["date", /\bdate\b/i],
  ["document", /\b(?:document|invoice|note|voucher|bill)\b/i],
  ["rate", /\brate\b/i],
  ["taxable", /\btaxable\b/i],
  ["gross", /\b(?:gross|total|invoice value)\b/i],
  ["tax", /\btax\b|\bigst\b/i],
];
export function registerRoles(columns: string[]): (RegisterRole | null)[] {
  const roles = columns.map((name) => REGISTER_COLUMNS.find(([, words]) => words.test(name))?.[0] ?? null);
  return roles.map((role, at) => (role && roles.indexOf(role) !== at ? null : role));
}

export const CURRENCY_CODE = /\b(?:INR|USD|EUR|GBP|AED|SGD|AUD|CAD|JPY|CNY|CHF|HKD|NZD|ZAR|SAR|QAR|MYR|THB|LKR|NPR|BDT)\b/;
/** A dollar sign alone does not say whose dollar, so it is deliberately missing. */
export const CURRENCY_SIGN: [RegExp, string][] = [[/₹|\bRs\.?(?![a-z])/, "INR"], [/€/, "EUR"], [/£/, "GBP"]];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE_PATTERN = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4})\b|\b([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b|\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/;
/**
 * Finds a date and writes it as YYYY-MM-DD. "05/06/2026" could be May or June, so it is returned as printed
 * and marked unsure.
 */
export function readDate(text: string): { value: string; printed: string; unsure: boolean } | null {
  const match = DATE_PATTERN.exec(text);
  if (!match) return null;
  const printed = match[0];
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  let parts: [string, number, number];
  if (match[1]) parts = [match[1], Number(match[2]), Number(match[3])];
  else if (match[4]) parts = [match[6]!, month(match[5]!), Number(match[4])];
  else if (match[7]) parts = [match[9]!, month(match[7]), Number(match[8])];
  else {
    const [first, second] = [Number(match[10]), Number(match[11])];
    if (first <= 12 && second <= 12 && first !== second) return { value: printed, printed, unsure: true };
    parts = first > 12 ? [match[12]!, second, first] : [match[12]!, first, second];
  }
  const [year, monthNumber, day] = parts;
  if (monthNumber < 1 || monthNumber > 12 || day < 1 || day > 31) return null;
  return { value: `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`, printed, unsure: false };
}
