// Turns saved pages into structured data. It reads text and tables only, so it works the same whether a page
// came from the PDF itself or from a model. Nothing here corrects the document: what is printed is kept, and
// anything doubtful becomes a warning.
import type { StoredPage } from "@/lib/processing/contract";
import { checkInvoice, checkRegister, checkText } from "./checks";
import { readNumber } from "./decimal";
import { clip, field, labelledValues, placedTables, sourceOf, textBlocks, type Pair, type PlacedTable, type TextBlock } from "./reading";
import { EXTRACTION_VERSION, nothing, type DocumentType, type Extraction, type Field, type Item, type Party, type Role, type Total } from "./schema";
import {
  CURRENCY_CODE, CURRENCY_SIGN, DATE_LABEL, GSTIN_LABEL, INVOICE_TITLE, NAME_LABEL, NUMBER_LABEL, ORIGINAL_LABEL, REFERENCE_LABEL,
  itemRoles, partyRoles, readDate, registerRoles, totalKind, totalRank, type ItemRole,
} from "./vocabulary";

export function extract(pages: StoredPage[]): Extraction {
  const blocks = textBlocks(pages);
  const tables = placedTables(pages);
  const pairs = labelledValues(blocks, tables, pages);
  const title = findTitle(pages);
  const type = classify(title.value ?? "", blocks, tables, pairs);

  const extraction: Extraction = {
    version: EXTRACTION_VERSION, type, title, parties: [], references: [], invoice: null, registration: null, register: null,
    sections: findSections(pages), annotations: findAnnotations(pages), warnings: [],
  };
  if (type === "gst_registration") {
    extraction.registration = readRegistration(pairs);
    const { legalName, gstin } = extraction.registration;
    extraction.parties = [{ role: "registrant", name: legalName, gstin }];
  } else if (type === "gst_register") {
    extraction.register = readRegister(tables, blocks);
  } else {
    extraction.parties = findParties(blocks, pairs);
    extraction.references = findReferences(pairs);
  }
  if (type === "invoice" || type === "credit_note") {
    extraction.invoice = readInvoice(type, blocks, tables, pairs);
    if (!extraction.parties.some(({ role }) => role === "seller")) {
      const letterhead = findLetterhead(pages);
      if (letterhead) extraction.parties.unshift({ role: "seller", name: letterhead, gstin: unclaimedGstin(pairs, extraction.parties) });
    }
  }
  extraction.warnings = [...checkText(extraction, pages), ...checkInvoice(extraction), ...checkRegister(extraction)];
  return extraction;
}

// What kind of document it is --------------------------------------------------------------------------

function findTitle(pages: StoredPage[]): Field {
  const first = pages[0];
  if (!first) return nothing;
  const block = first.content.blocks.find(({ kind }) => kind === "title") ?? first.content.blocks.find(({ kind }) => kind === "heading" || kind === "text");
  return block ? field(first.content.lines[block.from - 1]!.text.split("\t")[0]!, sourceOf(first, block.from)) : nothing;
}

function classify(title: string, blocks: TextBlock[], tables: PlacedTable[], pairs: Pair[]): DocumentType {
  // The title decides. Without a telling title, the first few lines may, and after that the content.
  const opening = blocks.filter(({ id }) => id.startsWith("1:")).flatMap(({ lines }) => lines.map(({ text }) => text)).slice(0, 12).filter((text) => text.length <= 60);
  for (const text of [title, ...opening]) {
    if (/\bregist(?:ration|ered)\b.*\b(?:certificate|record|details)\b|\b(?:certificate|form) (?:of (?:gst )?registration|gst reg)/i.test(text) && pairs.some(({ label }) => GSTIN_LABEL.test(label))) return "gst_registration";
    if (/\b(?:register|ledger|gstr-?\d\w?)\b/i.test(text) && !/\bregister(?:ed)?\s+(?:office|address)\b/i.test(text) && tables.some(isRegister)) return "gst_register";
    if (/\bcredit (?:note|memo)\b/i.test(text)) return "credit_note";
    if (/\b(?:tax invoice|invoice|bill of supply)\b/i.test(text) && !/\b(?:register|agreement|notice|summary|policy)\b/i.test(text)) return "invoice";
    if (/\b(?:agreement|contract|memorandum of understanding|terms and conditions)\b/i.test(text) && text.length <= 60 && !/\|/.test(text)) return "agreement";
    if (/\b(?:notice|circular|intimation)\b/i.test(text) && !/\|/.test(text)) return "notice";
    if (text === title && title && !/\b(?:original|copy|page)\b/i.test(title) && opening.length === 0) break;
  }
  if (tables.some(isItems) && pairs.some(({ label, value }) => totalKind(label) === "total" && readNumber(value))) return "invoice";
  return "other";
}

const isRegister = ({ table }: PlacedTable) => {
  const roles = registerRoles(table.columns);
  return roles.includes("document") && (roles.includes("gstin") || roles.includes("counterparty")) && (roles.includes("taxable") || roles.includes("gross"));
};
const isItems = ({ table }: PlacedTable) => {
  const roles = itemRoles(table.columns);
  return table.columns.length > 2 && roles.includes("description") && (roles.includes("amount") || roles.includes("unitPrice"));
};

// Parties ----------------------------------------------------------------------------------------------

/** "Halcyon Pumps Limited, Coimbatore. Supplied by us as distributor." names "Halcyon Pumps Limited": a name ends at the
 * end of its sentence, and a town after a company suffix is an address. "Pvt. Ltd." does not end a sentence. */
const SUFFIX = "(?:limited|ltd|llp|inc|plc|gmbh|company|co|corporation|corp|works|industries)";
function nameOnly(value: string) {
  const sentence = value.replace(new RegExp(`(?<=\\p{L}{3})\\.\\s+(?!(?i:${SUFFIX})\\b)[A-Z][a-z]+\\s.*$`, "u"), "");
  return sentence.replace(new RegExp(`(\\b${SUFFIX}\\.?),\\s*[A-Z][\\p{L} -]{1,30}$`, "iu"), "$1");
}
const looksLikeName = (text: string) => /\p{L}{2}/u.test(text) && text.length <= 120 && !/@|^\+?\d[\d\s-]{6,}$/.test(text) && readNumber(text) === null && !readDate(text);

/** Reads boxes such as "Bill to", and labels such as "Manufacturer: ...". A role is only ever taken from its own words. */
function findParties(blocks: TextBlock[], pairs: Pair[]): Party[] {
  const found: Party[] = [];
  const note = (role: Role, name: Field, gstin: Field = nothing) => {
    const same = found.find((party) => party.role === role && party.name.value?.toLowerCase() === name.value?.toLowerCase());
    if (!same) found.push({ role, name, gstin });
    else if (!same.gstin.value) same.gstin = gstin;
  };
  for (const block of blocks) {
    // The role is in the heading above the box, or in the box's own first line.
    const own = block.lines[0]!;
    const inside = !block.heading || partyRoles(block.heading).length === 0;
    const label = inside ? own.text.replace(/:$/, "") : block.heading!;
    const roles = label.length <= 40 && !/: \S/.test(label) ? partyRoles(label) : [];
    const lines = inside ? block.lines.slice(1) : block.lines;
    if (block.kind !== "text" || roles.length === 0 || lines.length === 0) continue;
    const within = pairs.filter((pair) => pair.block === block.id);
    const named = within.find((pair) => NAME_LABEL.test(pair.label));
    const plain = lines.find(({ text }) => !/^[^:]{1,40}:\s/.test(text) && looksLikeName(text.split("\t")[0]!));
    const gst = within.find((pair) => GSTIN_LABEL.test(pair.label));
    const name = named ? field(named.value, named.source, named.review) : plain ? field(plain.text.split("\t")[0]!, plain.source, Boolean(plain.line.hand)) : null;
    if (name) for (const role of roles) note(role, name, gst ? field(gst.value, gst.source, gst.review) : nothing);
  }
  for (const pair of pairs) {
    const roles = partyRoles(pair.label);
    if (GSTIN_LABEL.test(pair.label)) {
      // "Supplier GSTIN: ..." says whose it is. A bare GSTIN outside a party's box does not.
      for (const party of found) if (roles.includes(party.role) && !party.gstin.value) party.gstin = field(pair.value, pair.source, pair.review);
    } else if (looksLikeName(pair.value)) for (const role of roles) note(role, field(nameOnly(pair.value.split("\t")[0]!), pair.source, pair.review));
  }
  return found;
}

/** The largest line on the first page that is not a document title is usually the sender's name. Always marked for review. */
function findLetterhead(pages: StoredPage[]): Field | null {
  const page = pages[0]!;
  const inTables = new Set(page.content.blocks.filter(({ kind }) => kind === "table").flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, at) => from + at - 1)));
  const top = page.content.lines.map((line, at) => ({ line, at })).filter(({ line, at }) => line.box && line.box[1] < 0.25 && !line.hand && !line.illegible && !inTables.has(at));
  const candidates = top.flatMap(({ line, at }) => line.text.split("\t").map((text) => ({ text: text.trim(), at, size: line.box![3] })))
    .filter(({ text }) => looksLikeName(text) && partyRoles(text).length === 0 && !/\b(?:invoice|bill|credit note|original|duplicate|copy|page|date)\b|:/i.test(text));
  const best = candidates.sort((a, b) => b.size - a.size || a.at - b.at)[0];
  return best ? field(best.text, sourceOf(page, best.at + 1), true) : null;
}

/** If exactly one GSTIN on the document belongs to no named party, it is probably the sender's. Marked for review. */
function unclaimedGstin(pairs: Pair[], parties: Party[]): Field {
  const claimed = new Set(parties.map(({ gstin }) => gstin.value));
  const free = pairs.filter((pair) => GSTIN_LABEL.test(pair.label) && !claimed.has(pair.value));
  return new Set(free.map(({ value }) => value)).size === 1 ? field(free[0]!.value, free[0]!.source, true) : nothing;
}

function findReferences(pairs: Pair[]) {
  const seen = new Set<string>();
  return pairs.flatMap((pair) => {
    const key = `${pair.label.toLowerCase()}|${pair.value.toLowerCase()}`;
    if (!REFERENCE_LABEL.test(pair.label) || NUMBER_LABEL.test(pair.label) || !/\d/.test(pair.value) || pair.value.length > 80 || seen.has(key) || seen.size >= 40) return [];
    seen.add(key);
    return [{ label: pair.label, field: field(pair.value, pair.source, pair.review) }];
  });
}

// Invoices and credit notes ----------------------------------------------------------------------------

/** The value most often and most clearly stated. Different values for one thing are left for a person to settle. */
function choose(candidates: { value: string; field: Field; rank: number }[]): Field {
  const best = Math.max(0, ...candidates.map(({ rank }) => rank));
  const top = candidates.filter(({ rank }) => rank === best);
  if (top.length === 0) return nothing;
  const different = new Set(top.map(({ value }) => value.toLowerCase())).size > 1;
  return different ? { ...top[0]!.field, review: true } : top[0]!.field;
}

function readInvoice(type: DocumentType, blocks: TextBlock[], tables: PlacedTable[], pairs: Pair[]): NonNullable<Extraction["invoice"]> {
  const items = tables.filter(isItems);
  const titles = blocks.filter(({ kind }) => kind === "title" || kind === "heading").flatMap(({ lines }) => lines);
  const number = choose([
    ...pairs.filter(({ label, value }) => NUMBER_LABEL.test(label) && /\d/.test(value)).map((pair) => ({ value: pair.value, rank: 3, field: field(pair.value, pair.source, pair.review) })),
    ...pairs.filter(({ label, value }) => /^(?:tax )?invoice$/i.test(label) && /\d/.test(value) && !/\s/.test(value)).map((pair) => ({ value: pair.value, rank: 2, field: field(pair.value, pair.source, pair.review) })),
    ...titles.flatMap(({ text, source }) => { const match = INVOICE_TITLE.exec(text.split("\t").find((piece) => INVOICE_TITLE.test(piece)) ?? ""); return match ? [{ value: match[1]!, rank: 2, field: field(match[1]!, source) }] : []; }),
  ]);
  const original = choose(pairs.filter(({ label, value }) => ORIGINAL_LABEL.test(label) && /\d/.test(value)).map((pair) => ({ value: pair.value, rank: 1, field: field(pair.value, pair.source, pair.review) })));
  const { rows, totals: inside } = readItems(items);
  const totals = [...findTotals(pairs, items), ...inside];
  const printed = totals.filter(({ kind }) => kind === "total");
  return {
    number, date: findDate(blocks, pairs), currency: findCurrency(blocks, tables, pairs), originalInvoice: type === "credit_note" ? original : nothing,
    items: rows, totals,
    total: choose(printed.map((total) => ({ value: total.value, rank: totalRank(total.label), field: { value: total.value, review: total.review, source: total.source } }))),
  };
}

function findDate(blocks: TextBlock[], pairs: Pair[]): Field {
  const labelled = pairs.filter(({ label }) => DATE_LABEL.test(label)).flatMap((pair) => {
    const date = readDate(pair.value);
    return date ? [{ value: date.value, rank: 1, field: field(date.value, pair.source, pair.review || date.unsure) }] : [];
  });
  if (labelled.length > 0) return choose(labelled);
  // Many invoices print a bare date beside the number. Use it only if the top of the page has just one.
  const bare = blocks.filter(({ id, heading }) => id.startsWith("1:") && !heading).slice(0, 4).flatMap(({ lines }) => lines)
    .filter(({ text }) => !/\b(?:due|deliver|order|valid|period)/i.test(text)).flatMap(({ text, source }) => { const date = readDate(text); return date ? [{ date, source }] : []; });
  const [first] = bare;
  return first && new Set(bare.map(({ date }) => date.value)).size === 1 ? field(first.date.value, first.source, first.date.unsure) : nothing;
}

function findCurrency(blocks: TextBlock[], tables: PlacedTable[], pairs: Pair[]): Field {
  const codeIn = (text: string) => CURRENCY_CODE.exec(text)?.[0] ?? CURRENCY_SIGN.find(([sign]) => sign.test(text))?.[1];
  const stated = pairs.find(({ label, value }) => /\bcurrency\b/i.test(label) && codeIn(value));
  if (stated) return field(codeIn(stated.value)!, stated.source, stated.review);
  const seen = [
    ...blocks.flatMap(({ lines }) => lines),
    ...tables.filter(({ table }) => table.header !== null).map(({ table, page, lines }) => ({ text: table.columns.join("  "), source: { page, line: table.header, box: lines[table.header! - 1]!.box, text: clip(table.columns.join("  ")) } })),
  ].flatMap(({ text, source }) => { const code = codeIn(text); return code ? [{ value: code, rank: 1, field: field(code, source) }] : []; });
  return choose(seen);
}

/** Printed totals, wherever they stand outside the item rows. Each distinct line is kept once. */
function findTotals(pairs: Pair[], items: PlacedTable[]): Total[] {
  const itemBlocks = new Set(items.map(({ page, table }) => `${page}:${table.id}`));
  const firstItems = items[0];
  const found: Total[] = [];
  for (const pair of pairs) {
    const kind = totalKind(pair.label);
    const value = readNumber(pair.value) ?? (kind ? readNumber(/^[A-Z₹$€£. ]{0,5}[-(]?[\d,. ]*\d\)?/.exec(pair.value)?.[0]) : null);
    if (!kind || value === null || /%\s*$/.test(pair.value) || itemBlocks.has(pair.block) || /\b(?:qty|quantity|pieces|units|items|weight)\b/i.test(pair.label)) continue;
    // Anything above the items is a header box, not a total, unless it is the total itself.
    if (firstItems && kind !== "total" && pair.source.page === firstItems.page && pair.source.line! < firstItems.table.rows[0]!.line) continue;
    if (found.some((total) => total.label.toLowerCase() === pair.label.toLowerCase() && total.value === value && (kind !== "tax" || total.source.page !== pair.source.page || total.source.line === pair.source.line))) continue;
    found.push({ kind, label: clip(pair.label, 100), value, review: pair.review, source: pair.source });
  }
  return found;
}

function readItems(tables: PlacedTable[]): { rows: Item[]; totals: Total[] } {
  const rows: Item[] = [];
  const totals: Total[] = [];
  const shape = tables[0] && itemRoles(tables[0].table.columns).join();
  for (const placed of tables) {
    const { table } = placed;
    const roles = itemRoles(table.columns);
    if (roles.join() !== shape) continue; // a different table that happens to list goods
    table.rows.forEach(({ cells }, at) => {
      const get = (role: ItemRole) => { const column = roles.indexOf(role); return column === -1 ? null : cells[column] ?? null; };
      const number = (role: ItemRole) => { const text = get(role); return text === null ? null : readNumber(text) ?? text; };
      const source = placed.source(at);
      const filled = cells.filter((cell) => cell !== null);
      const label = filled[0] ?? "";
      // A totals line inside the table: no quantity or price, or no description at all with only a label and an amount
      // ("Value of supply … -3,084.00" may start under the quantity column). An item always has a description.
      const totalsLine = (get("quantity") === null && get("unitPrice") === null) || (get("description") === null && readNumber(label) === null);
      const kind = filled.length <= 3 && totalsLine ? totalKind(label) : null;
      const printed = readNumber(filled.at(-1));
      if (kind && printed) { totals.push({ kind, label: clip(label, 100), value: printed, review: Boolean(table.hand), source }); return; }
      if (filled.length < 2) return; // a group heading inside the table; it stays in the transcription
      // "45 KG" holds a quantity and its unit.
      const measure = /^([-+]?[\d.,]+)\s*([A-Za-z][\w./]*)?$/.exec(get("quantity") ?? "");
      rows.push({
        id: `i${rows.length + 1}`, source, description: get("description"), sku: get("sku"), hsn: get("hsn"),
        quantity: measure ? readNumber(measure[1]) : get("quantity"), unit: measure?.[2] ?? get("unit"),
        unitPrice: number("unitPrice"), discount: get("discount"), taxRate: get("taxRate"), amount: number("amount"),
        calculatedAmount: null, review: Boolean(table.hand),
      });
    });
  }
  return { rows, totals };
}

// Other kinds ------------------------------------------------------------------------------------------

function readRegistration(pairs: Pair[]): NonNullable<Extraction["registration"]> {
  const get = (words: RegExp, read: (value: string) => string | null = (value) => value) => {
    for (const pair of pairs) { const value = words.test(pair.label) ? read(pair.value) : null; if (value) return field(value, pair.source, pair.review); }
    return nothing;
  };
  const legalName = get(/\blegal name\b/i);
  return {
    legalName: legalName.value ? legalName : get(/^(?:registrant|name|business name|name of (?:the )?(?:taxpayer|business))$/i),
    tradeName: get(/\btrade name\b/i), gstin: get(GSTIN_LABEL), status: get(/^status$|\bregistration status\b/i),
    effectiveFrom: get(/\beffective (?:from|date)\b|\bdate of (?:registration|liability)\b|\bvalid from\b/i, (value) => readDate(value)?.value ?? value),
    constitution: get(/\bconstitution\b/i),
  };
}

function readRegister(tables: PlacedTable[], blocks: TextBlock[]): NonNullable<Extraction["register"]> {
  const own = tables.filter(isRegister);
  const columns = own[0]!.table.columns;
  const roles = registerRoles(columns);
  const stated = blocks.flatMap(({ lines }) => lines).map(({ text }) => /\b(?:records?|rows?|entries|lines?)\b.*\bof ([\d,]+)\b/i.exec(text)?.[1]).find(Boolean);
  return {
    columns: columns.map((name, at) => ({ name: clip(name, 100), role: roles[at]! })),
    rows: own.filter(({ table }) => table.columns.length === columns.length).flatMap((placed) => placed.table.rows.map((row, at) => ({ row, source: placed.source(at) })))
      .map(({ row, source }, at) => ({ id: `r${at + 1}`, source: { ...source, text: clip(source.text, 120) }, cells: row.cells.map((cell) => (cell === null ? null : clip(cell))) })),
    statedRows: stated ? Number(stated.replaceAll(",", "")) : null,
  };
}

function findSections(pages: StoredPage[]): Extraction["sections"] {
  return pages.flatMap((page) => page.content.blocks.filter(({ kind }) => kind === "heading").map((block) => {
    const text = page.content.lines[block.from - 1]!.text;
    const numbered = /^((?:section|clause|article|schedule|annexure|part)\s+[\dA-Z]+|\d+(?:\.\d+)*)[.):]?\s+(.*)$/i.exec(text);
    return { number: numbered?.[1] ?? null, title: clip(numbered?.[2] ?? text, 200), source: sourceOf(page, block.from) };
  })).slice(0, 500);
}

function findAnnotations(pages: StoredPage[]): Extraction["annotations"] {
  return pages.flatMap((page) => {
    const inTables = new Set(page.content.tables.flatMap(({ header, rows }) => [header, ...rows.map(({ line }) => line)]));
    return page.content.lines.flatMap((line, at) => ((line.hand || line.illegible) && !inTables.has(at + 1)
      ? [{ text: line.illegible ? null : line.text, source: sourceOf(page, at + 1) }] : []));
  }).slice(0, 200);
}
