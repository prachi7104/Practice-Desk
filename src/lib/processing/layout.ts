// Turns positioned text into lines, blocks and tables. It knows about geometry and a few general words that
// head columns or totals; nothing here depends on a vendor, a page size or a coordinate.
import { PAGE_VERSION, type Box, type PageContent } from "./contract";

/** A run of text as a PDF places it, measured from the top left. `angle` is in degrees. */
export type Item = { text: string; x: number; y: number; width: number; height: number; angle?: number };
type Segment = { text: string; x0: number; x1: number; top: number; bottom: number; size: number; items: Item[] };
type Row = { segments: Segment[]; top: number; bottom: number; size: number };
type Column = { name: string; x0: number; x1: number; anchors: [left: number, right: number][] };
type Grid = { start: number; end: number; columns: Column[]; header: Row[]; rows: { cells: (Segment[] | null)[]; rows: Row[] }[] };

const NUMBER = /^[-+(]*\s*(?:[A-Z]{3}|Rs\.?|[₹$€£])?\s*[-+(]*\d[\d,.\s]*\)?\s*-?\s*(?:%|[A-Za-z]{1,8}\.?)?$/;
const DATE = /^(?:\d{1,4}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ]\d{2,4}|[A-Za-z]{3,9} \d{1,2},? \d{4})$/;
/** Words that commonly head a column in business documents. They settle doubtful cases; they are not required. */
const COLUMN_WORD = /\b(?:description|particulars|items?|goods|products?|services?|details|sku|code|hsn|sac|qty|quantity|units?|uom|rate|price|cost|tax(?:able)?|gst|vat|igst|cgst|sgst|disc(?:ount)?|amount|total|value|net|gross|sl|sr|s\.?no|no|date|reference|ref|invoice|document|status|period|section|counterparty|party|gstin)\b|^#$/i;
const PARTY_WORD = /\b(?:bill(?:ed)?|ship(?:ped)?|sold|deliver(?:y|ed)?|invoiced?|remit) (?:to|from|by)\b|^(?:from|to|buyer|seller|supplier|vendor|consignee|consignor|customer)\b/i;
const TOTAL_WORD = /^(?:(?:page |invoice |grand |net |order )?(?:sub[- ]?)?total|net (?:taxable|amount|value)|taxable (?:value|amount)|amount (?:due|payable)|balance due|carried forward|brought forward|discount|less\b|add\b|round(?:ing|ed)?|[cisu]gst\b|igst\b|gst\b|vat\b|tax\b|freight|shipping|handling|carriage|packing)/i;

const isValue = (text: string) => NUMBER.test(text) || DATE.test(text);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const gapBetween = (above: Row, below: Row) => below.bottom - above.bottom;

/** Builds one page of content from its text. Coordinates may be in any unit, as long as they all share it. */
export function buildPage(items: Item[], width: number, height: number): PageContent {
  const upright = items.filter((item) => Math.abs(item.angle ?? 0) < 1.5);
  const slanted = items.filter((item) => Math.abs(item.angle ?? 0) >= 1.5);
  const rows = toRows(upright);
  const page = new PageBuilder(width, height);
  const bodySize = typicalSize(rows);

  let from = 0;
  for (const grid of findTables(rows)) {
    addText(page, rows.slice(from, grid.start), bodySize);
    page.table(grid);
    from = grid.end;
  }
  addText(page, rows.slice(from), bodySize);
  // Text at an angle on an upright page was laid over it: a stamp, a margin note, or simulated handwriting.
  for (const item of slanted) page.note(item);
  return page.content;
}

class PageBuilder {
  readonly content: PageContent = { version: PAGE_VERSION, lines: [], blocks: [], tables: [] };
  constructor(private readonly width: number, private readonly height: number) {}

  box(parts: { x0: number; x1: number; top: number; bottom: number }[]): Box {
    return toBox(Math.min(...parts.map((p) => p.x0)) / this.width, Math.min(...parts.map((p) => p.top)) / this.height,
      Math.max(...parts.map((p) => p.x1)) / this.width, Math.max(...parts.map((p) => p.bottom)) / this.height);
  }

  block(kind: PageContent["blocks"][number]["kind"], lines: { text: string; box: Box; hand?: true }[]) {
    if (lines.length === 0) return;
    const from = this.content.lines.length + 1;
    this.content.lines.push(...lines);
    this.content.blocks.push({ id: `b${this.content.blocks.length + 1}`, kind, from, to: this.content.lines.length });
  }

  text(kind: "title" | "heading" | "text", rows: Row[]) {
    this.block(kind, rows.map((row) => ({ text: row.segments.map((segment) => segment.text).join("\t"), box: this.box(row.segments) })));
  }

  note(item: Item) {
    const radians = ((item.angle ?? 0) * Math.PI) / 180;
    const [dx, dy] = [Math.cos(radians) * item.width, Math.sin(radians) * item.width];
    const part = { x0: item.x + Math.min(0, dx), x1: item.x + Math.max(0, dx) + item.height * Math.abs(Math.sin(radians)), top: item.y + Math.min(0, dy), bottom: item.y + item.height + Math.max(0, dy) };
    this.block("note", [{ text: item.text.trim(), box: this.box([part]), hand: true }]);
  }

  table({ columns, header, rows }: Grid) {
    const { lines, blocks, tables } = this.content;
    const from = lines.length + 1;
    if (header.length > 0) lines.push({ text: columns.map((column) => column.name).join("\t"), box: this.box(header.flatMap((row) => row.segments)) });
    const stored = rows.map(({ cells }) => {
      const parts = cells.flatMap((cell) => cell ?? []);
      const texts = cells.map((cell) => (cell ? cell.map((segment) => segment.text).join(" ") : null));
      lines.push({ text: texts.map((value) => value ?? "").join("\t").trimEnd(), box: this.box(parts) });
      return { line: lines.length, box: this.box(parts), cells: texts, boxes: cells.map((cell) => (cell ? this.box(cell) : null)) };
    });
    const everything = [...header, ...rows.flatMap((row) => row.rows)].flatMap((row) => row.segments);
    tables.push({ id: `t${tables.length + 1}`, box: this.box(everything), header: header.length > 0 ? from : null, columns: columns.map((column) => column.name), rows: stored });
    blocks.push({ id: `b${blocks.length + 1}`, kind: "table", from, to: lines.length });
  }
}

const unit = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 10_000) / 10_000;
/** From the edges of a rectangle, already as fractions of the page. */
export const toBox = (left: number, top: number, right: number, bottom: number): Box => [unit(left), unit(top), unit(unit(right) - unit(left)), unit(unit(bottom) - unit(top))];

// Rows and segments -----------------------------------------------------------------------------------

/** Groups text sharing a baseline, then splits each row wherever there is a gap wider than a word space. */
export function toRows(items: Item[]): Row[] {
  const groups: Item[][] = [];
  for (const item of [...items].sort((a, b) => a.y + a.height - (b.y + b.height) || a.x - b.x)) {
    const group = groups.at(-1);
    const first = group?.[0];
    const same = first && Math.abs(first.y + first.height - (item.y + item.height)) <= Math.min(first.height, item.height) * 0.4;
    if (same) group!.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => toRow(group)).filter((row) => row.segments.length > 0);
}

function toRow(items: Item[]): Row {
  const segments: Segment[] = [];
  for (const item of [...items].sort((a, b) => a.x - b.x)) {
    const open = segments.at(-1);
    const gap = open ? item.x - open.x1 : 0;
    if (open && gap <= Math.max(open.size, item.height)) append(open, item, gap);
    else segments.push(segmentOf(item));
  }
  const kept = segments.map((segment) => ({ ...segment, text: segment.text.replace(/\s+/g, " ").trim() })).filter((segment) => segment.text);
  return { segments: kept, top: Math.min(...kept.map((s) => s.top)), bottom: Math.max(...kept.map((s) => s.bottom)), size: Math.max(0, ...kept.map((s) => s.size)) };
}

const segmentOf = (item: Item): Segment => ({ text: item.text, x0: item.x, x1: item.x + item.width, top: item.y, bottom: item.y + item.height, size: item.height, items: [item] });
function append(segment: Segment, item: Item, gap: number) {
  segment.text += (gap > item.height * 0.15 ? " " : "") + item.text;
  segment.x1 = Math.max(segment.x1, item.x + item.width);
  segment.top = Math.min(segment.top, item.y);
  segment.bottom = Math.max(segment.bottom, item.y + item.height);
  segment.size = Math.max(segment.size, item.height);
  segment.items.push(item);
}

/** The size most of the page's characters are set in. */
function typicalSize(rows: Row[]) {
  const counts = new Map<number, number>();
  for (const { segments } of rows) for (const { size, text } of segments) counts.set(Math.round(size * 2) / 2, (counts.get(Math.round(size * 2) / 2) ?? 0) + text.length);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

// Tables ----------------------------------------------------------------------------------------------

function findTables(rows: Row[]): Grid[] {
  const found: Grid[] = [];
  let index = 0;
  while (index < rows.length) {
    const grid = tableAt(rows, index) ?? gridAt(rows, index);
    if (grid) found.push(grid);
    index = grid ? grid.end : index + 1;
  }
  return found;
}

/** A row of short labels, followed by at least one row whose cells line up beneath them. */
function tableAt(rows: Row[], start: number): Grid | null {
  const head = rows[start]!;
  const labels = head.segments;
  if (labels.length < 2 || labels.some(({ text }) => isValue(text) || text.length > 45 || /[:;]$|: /.test(text))) return null;
  const known = labels.filter(({ text }) => COLUMN_WORD.test(text)).length;
  const parties = labels.filter(({ text }) => PARTY_WORD.test(text)).length;
  if (parties * 2 >= labels.length) return null; // party boxes standing side by side, not a table

  const header = [head];
  let next = start + 1;
  // A heading may take two lines, such as "Unit" above "price".
  const below = rows[next];
  if (below && rows[next + 1] && gapBetween(head, below) <= head.size * 1.6 && below.segments.length <= labels.length
      && below.segments.every((part) => !isValue(part.text) && labels.some((label) => part.x0 < label.x1 && part.x1 > label.x0))
      && gapBetween(below, rows[next + 1]!) > gapBetween(head, below) * 1.1) {
    header.push(below);
    next += 1;
  }
  const columns: Column[] = labels.map((label) => {
    const parts = header.flatMap((row) => row.segments.filter((part) => part === label || (row !== head && part.x0 < label.x1 && part.x1 > label.x0)));
    const [x0, x1] = [Math.min(...parts.map((p) => p.x0)), Math.max(...parts.map((p) => p.x1))];
    return { name: parts.map((part) => part.text).join(" "), x0, x1, anchors: [[x0, x1]] };
  });

  const body = bodyRows(rows, next, columns, header);
  if (labels.length === 2) {
    // Two labels are weak evidence, so the second must head a column of numbers, and only such rows count.
    if (!/\b(?:amount|total|value|inr|usd|eur|gbp)\b/i.test(labels[1]!.text)) return null;
    const other = body.findIndex((row) => row.segments.length !== 2 || !NUMBER.test(row.segments[1]!.text));
    if (other !== -1) body.length = other;
  }
  const aligned = body.filter((row) => row.segments.length >= 2 && row.segments.length <= columns.length).length;
  if (aligned < 1 || (known < 2 && labels.length > 2 && (aligned < 2 || aligned < body.length * 0.6))) return null;
  return buildGrid(start, next, columns, header, body);
}

/** Rows that belong under these columns, stopping at totals, prose, a repeated heading or a wide gap. */
function bodyRows(rows: Row[], from: number, columns: Column[], header: Row[]): Row[] {
  const body: Row[] = [];
  const names = header[0]!.segments.map((segment) => segment.text).join("|");
  let pitch = 0;
  for (let index = from; index < rows.length; index += 1) {
    const row = rows[index]!;
    const gap = gapBetween(rows[index - 1]!, row);
    if (body.length === 0 ? gap > row.size * 6 : gap > Math.max(pitch * 1.8, row.size * 2.6)) break;
    if (row.segments.map((segment) => segment.text).join("|") === names) break;
    const [first] = row.segments;
    if (columns.length > 2 && TOTAL_WORD.test(first!.text) && row.segments.length <= 4 && row.segments.length < columns.length
        && (row.segments.length === 1 || NUMBER.test(row.segments.at(-1)!.text))) break;
    if (row.segments.some((segment) => isProse(segment, columns))) break;
    // Labels after rows of numbers head a new table, such as the summary below the items.
    const values = row.segments.some((segment) => isValue(segment.text));
    if (!values && body.length > 0 && row.segments.length > 1 && body.every((r) => r.segments.some((s) => isValue(s.text)))
        && row.segments.some((segment) => COLUMN_WORD.test(segment.text)) && rows[index + 1]?.segments.some((segment) => isValue(segment.text))) break;
    pitch = Math.max(pitch, gap);
    body.push(row);
  }
  return body;
}

/** Text running across the start of two or more further columns is a sentence, not a cell. */
const isProse = (segment: Segment, columns: Column[]) => columns.filter((column) => column.x0 > segment.x0 + segment.size && column.x0 < segment.x1 - segment.size).length >= (columns.length > 2 ? 2 : 1);

/** Rows of aligned cells with no heading, as when a table continues on a new page. */
function gridAt(rows: Row[], start: number): Grid | null {
  const first = rows[start]!;
  const count = first.segments.length;
  if (count < 3) return null;
  const tolerance = first.size * 0.5;
  const body = [first];
  const full = [first];
  for (let index = start + 1; index < rows.length; index += 1) {
    const row = rows[index]!;
    // One piece of text, close below and in line with a column of words, is the rest of the cell above it.
    const [only] = row.segments;
    const wraps = row.segments.length === 1 && !isValue(only!.text) && gapBetween(rows[index - 1]!, row) <= first.size * 1.75
      && first.segments.some((segment) => !isValue(segment.text) && Math.abs(segment.x0 - only!.x0) <= tolerance);
    if (wraps) { body.push(row); continue; }
    if (row.segments.length !== count || gapBetween(rows[index - 1]!, row) > first.size * 5) break;
    if (!row.segments.every((segment, at) => Math.abs(segment.x0 - first.segments[at]!.x0) <= tolerance || Math.abs(segment.x1 - first.segments[at]!.x1) <= tolerance)) break;
    body.push(row);
    full.push(row);
  }
  const numeric = first.segments.filter((_, at) => full.every((row) => isValue(row.segments[at]!.text))).length;
  if (full.length < 3 || numeric === 0) return null;
  const columns = first.segments.map((_, at): Column => {
    const [x0, x1] = [Math.min(...full.map((row) => row.segments[at]!.x0)), Math.max(...full.map((row) => row.segments[at]!.x1))];
    return { name: "", x0, x1, anchors: [[x0, x1]] };
  });
  return buildGrid(start, start, columns, [], body);
}

function buildGrid(start: number, bodyStart: number, columns: Column[], header: Row[], body: Row[]): Grid {
  // The first pass uses the headings' edges; the second also uses where most cells turned out to be.
  for (let pass = 0; pass < 2; pass += 1) {
    const cells = body.map((row) => placeCells(row, columns));
    if (pass === 1) break;
    columns.forEach((column, at) => {
      const own = cells.flatMap((row) => row[at] ?? []);
      if (own.length >= 2) column.anchors.push([median(own.map((s) => s.x0)), median(own.map((s) => s.x1))]);
    });
  }
  const placed = body.map((row) => ({ row, cells: placeCells(row, columns) }));
  const logical = joinWrapped(placed, columns);
  return { start, end: bodyStart + body.length - logical.dropped, columns, header, rows: logical.rows };
}

/** Puts each piece of a row under the column whose left edge, right edge or centre it is nearest to. */
function placeCells(row: Row, columns: Column[]): (Segment[] | null)[] {
  const cells: (Segment[] | null)[] = columns.map(() => null);
  for (const segment of row.segments.flatMap((part) => splitAcross(part, columns))) {
    let best = 0;
    let distance = Infinity;
    columns.forEach((column, at) => {
      for (const [left, right] of column.anchors) {
        const near = Math.min(Math.abs(segment.x0 - left), Math.abs(segment.x1 - right), Math.abs((segment.x0 + segment.x1 - left - right) / 2));
        if (near < distance - 0.01) [best, distance] = [at, near];
      }
    });
    (cells[best] ??= []).push(segment);
  }
  return cells;
}

/** Two cells can sit closer than a word space. If the PDF wrote them separately, split where a column starts. */
function splitAcross(segment: Segment, columns: Column[]): Segment[] {
  const parts: Segment[] = [];
  for (const item of segment.items) {
    if (!item.text.trim()) continue;
    const open = parts.at(-1);
    const starts = columns.some((column) => column.anchors.some(([left]) => Math.abs(item.x - left) <= item.height * 0.3 && segment.x0 < left - item.height));
    if (open && !starts) append(open, item, item.x - open.x1);
    else parts.push(segmentOf(item));
  }
  return parts.length > 1 ? parts.map((part) => ({ ...part, text: part.text.replace(/\s+/g, " ").trim() })) : [segment];
}

type Placed = { row: Row; cells: (Segment[] | null)[] };
/**
 * Joins lines of wrapped text to the row they belong to. A row that fills a column of numbers is a row of its
 * own; text between two such rows joins whichever is closer, or the one above when it cannot tell.
 */
function joinWrapped(placed: Placed[], columns: Column[]) {
  const numeric = columns.map((_, at) => {
    const own = placed.flatMap(({ cells }) => (cells[at] ? [cells[at].map((s) => s.text).join(" ")] : []));
    return own.length > 0 && own.filter(isValue).length >= own.length * 0.8;
  });
  const hasNumbers = numeric.some(Boolean);
  const isAnchor = ({ cells }: Placed) => (hasNumbers ? cells.some((cell, at) => cell && numeric[at]) : cells[0] !== null && cells.filter(Boolean).length > 1);
  const anchors = placed.flatMap((row, at) => (isAnchor(row) ? [at] : []));
  const pitch = median(anchors.slice(1).map((at, index) => gapBetween(placed[anchors[index]!]!.row, placed[at]!.row)));
  const tight = (above: Row, below: Row) => gapBetween(above, below) <= Math.max(above.size, below.size) * 1.75 && (pitch === 0 || gapBetween(above, below) < pitch * 0.8);

  const owner = placed.map((_, at) => at);
  for (let at = 0; at < placed.length; at += 1) {
    if (isAnchor(placed[at]!)) continue;
    let end = at;
    while (end + 1 < placed.length && !isAnchor(placed[end + 1]!)) end += 1;
    const gaps = []; // between each neighbouring pair, from the row above this run to the row below it
    for (let k = at; k <= end + 1; k += 1) gaps.push(k > 0 && k < placed.length ? gapBetween(placed[k - 1]!.row, placed[k]!.row) : Infinity);
    const widest = Math.max(...gaps);
    const cut = widest - Math.min(...gaps) < 0.5 ? gaps.length - 1 : gaps.indexOf(widest); // evenly spaced lines join the row above
    for (let k = at; k < at + cut; k += 1) if (k > 0 && tight(placed[k - 1]!.row, placed[k]!.row)) owner[k] = owner[k - 1]!;
    for (let k = end; k >= at + cut; k -= 1) if (k + 1 < placed.length && tight(placed[k]!.row, placed[k + 1]!.row)) owner[k] = owner[k + 1]!;
    at = end;
  }

  const groups = new Map<number, Placed[]>();
  placed.forEach((row, at) => groups.set(owner[at]!, [...(groups.get(owner[at]!) ?? []), row]));
  const rows = [...groups.values()].sort((a, b) => a[0]!.row.top - b[0]!.row.top);
  // A lone line of text after the last row of numbers belongs to whatever follows the table.
  let dropped = 0;
  while (hasNumbers && rows.length > 1 && !rows.at(-1)!.some(isAnchor) && rows.at(-1)!.every(({ cells }) => cells.filter(Boolean).length === 1)) dropped += rows.pop()!.length;
  return {
    dropped,
    rows: rows.map((group) => ({
      rows: group.map(({ row }) => row),
      cells: columns.map((_, at) => { const own = group.flatMap(({ cells }) => cells[at] ?? []); return own.length > 0 ? own : null; }),
    })),
  };
}

// Text outside tables ---------------------------------------------------------------------------------

/** Reads side-by-side columns one after the other, and everything else from top to bottom. */
function addText(page: PageBuilder, rows: Row[], bodySize: number) {
  for (const column of splitColumns(rows)) addBlocks(page, column, bodySize);
}

function splitColumns(rows: Row[]): Row[][] {
  const parts: Row[][] = [];
  let plain: Row[] = [];
  let start = 0;
  while (start < rows.length) {
    const run = columnsFrom(rows, start);
    if (run) {
      if (plain.length > 0) parts.push(plain);
      plain = [];
      for (const side of run.sides) parts.push(...splitColumns(side));
      start = run.end;
    } else plain.push(rows[start++]!);
  }
  if (plain.length > 0) parts.push(plain);
  return parts;
}

/** The longest run of rows, from `start`, with one empty strip down the middle that nothing crosses. */
function columnsFrom(rows: Row[], start: number): { end: number; sides: Row[][] } | null {
  if (rows[start]!.segments.length < 2) return null;
  let strip: [number, number] | null = null;
  let end = start;
  let both = 0;
  const usual = median(rows.slice(start, start + 12).slice(1).map((row, at) => gapBetween(rows[start + at]!, row)));
  for (; end < rows.length; end += 1) {
    const row = rows[end]!;
    // A wide gap starts a new group, so boxes in a second band are read after both boxes in the first.
    if (end > start && gapBetween(rows[end - 1]!, row) > Math.max(usual * 1.8, row.size * 2.5)) break;
    const gaps: [number, number][] = [];
    const edges = row.segments;
    gaps.push([-Infinity, edges[0]!.x0], [edges.at(-1)!.x1, Infinity]);
    for (let at = 1; at < edges.length; at += 1) gaps.push([edges[at - 1]!.x1, edges[at]!.x0]);
    const candidates: [number, number][] = strip ? gaps.map(([a, b]) => [Math.max(a, strip![0]), Math.min(b, strip![1])]) : gaps.slice(2);
    const widest = candidates.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    if (!widest || widest[1] - widest[0] < row.size * 1.5) break;
    strip = widest;
    if (edges[0]!.x1 <= strip[0] + 0.01 && edges.at(-1)!.x0 >= strip[1] - 0.01) both += 1;
  }
  if (!strip || both < 2) return null;
  const run = rows.slice(start, end);
  const half = (keep: (segment: Segment) => boolean) => run.flatMap((row): Row[] => {
    const segments = row.segments.filter(keep);
    return segments.length ? [{ ...row, segments, top: Math.min(...segments.map((s) => s.top)), bottom: Math.max(...segments.map((s) => s.bottom)), size: Math.max(...segments.map((s) => s.size)) }] : [];
  });
  const [left, right] = [half((segment) => segment.x1 <= strip![0] + 0.01), half((segment) => segment.x0 >= strip![1] - 0.01)];
  // Labels on the left with their values on the right are one list. Splitting them would lose the pairing.
  const label = left.filter((row) => /:$/.test(row.segments.at(-1)!.text)).length;
  const values = right.filter((row) => row.segments.length === 1 && isValue(row.segments[0]!.text)).length;
  if (label * 2 >= left.length || values * 2 >= right.length) return null;
  return { end, sides: [left, right] };
}

const NUMBERED = /^(?:\d{1,3}(?:\.\d{1,3})+\.?|\d{1,3}[.)]|(?:section|clause|article|schedule|annexure|part) [\dA-Z]+[.:]?)\s+\p{Lu}/iu;
const textOf = (row: Row) => row.segments.map((segment) => segment.text).join(" ");

/** A short line set apart from the text around it by its number, size or capitals. */
function isHeading(row: Row, above: Row | undefined, below: Row | undefined, bodySize: number) {
  const text = textOf(row);
  if (text.length > 90 || row.segments.length > 1 || !/\p{L}{2}/u.test(text) || /[.,;]$|[.;] \p{Lu}/u.test(text.replace(/^[\w.]+[.)]? /, ""))) return false;
  const continues = (other: Row | undefined, gap: number) => Boolean(other) && gap < row.size * 1.6 && Math.abs(other!.size - row.size) < row.size * 0.05;
  if (NUMBERED.test(text)) return !above || !continues(above, gapBetween(above, row)) || /[.:;]$/.test(textOf(above));
  if (row.size >= bodySize * 1.15) return !/: \S/.test(text) && !(below && continues(below, gapBetween(row, below)));
  return text.length <= 60 && text === text.toUpperCase() && /\p{Lu}{2}/u.test(text) && !/:|\d{3}/.test(text);
}

/** Splits a column of text into headings and paragraphs. */
function addBlocks(page: PageBuilder, rows: Row[], bodySize: number) {
  const usual = median(rows.slice(1).map((row, at) => gapBetween(rows[at]!, row)));
  let open: Row[] = [];
  const close = () => { page.text("text", open); open = []; };
  rows.forEach((row, at) => {
    if (isHeading(row, rows[at - 1], rows[at + 1], bodySize)) {
      close();
      const isTitle = !page.content.blocks.some((block) => block.kind === "title") && row.size >= bodySize * 1.4;
      page.text(isTitle ? "title" : "heading", [row]);
      return;
    }
    const above = rows[at - 1];
    const apart = above && gapBetween(above, row) > Math.max(usual * 1.4, Math.min(above.size, row.size) * 1.9);
    if (apart || (above && NUMBERED.test(textOf(row)) && /[.;:]$/.test(textOf(above)))) close();
    open.push(row);
  });
  close();
}
