import Link from "next/link";
import { Info, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROWS_PER_PAGE } from "@/lib/documents/place";
import type { Extraction, Item, Total, Warning } from "@/lib/extraction/schema";
import { FieldRow, Panel, Place } from "./parts";
import { inspectorHref, type InspectorNavigation } from "./navigation";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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

export function Warnings({ warnings, rows, navigation, currency }: { warnings: Warning[]; rows: number; navigation: InspectorNavigation; currency?: string | null }) {
  const review = warnings.filter(({ severity }) => severity === "review");
  const info = warnings.filter(({ severity }) => severity === "info");
  return (
    <div className="space-y-4">
      {!warnings.length && <p className="rounded-lg bg-[var(--pd-soft)] p-4 text-sm text-muted-foreground">No warnings were recorded for this reading.</p>}
      {[...review, ...info].map((warning, index) => (
        <section key={index} className={warning.severity === "review"
          ? "space-y-3 rounded-[var(--pd-radius-card)] border border-[var(--pd-warning-border)] bg-[var(--pd-warning-soft)] p-5 text-[var(--pd-warning-text)]"
          : "space-y-3 rounded-[var(--pd-radius-card)] border bg-[var(--pd-soft)] p-5"}>
          <h3 className="flex items-center gap-2 font-display text-base font-bold">
            {warning.severity === "review" ? <TriangleAlert size={18} aria-hidden /> : <Info size={18} aria-hidden />}
            {warning.code === "total_mismatch" ? "Total amount mismatch" : warning.calculated !== undefined ? "Amount mismatch" : warning.severity === "review" ? "Needs review" : "Extraction note"}
          </h3>
          <p className="wrap-anywhere text-sm">{warning.message}</p>
          {warning.calculated !== undefined && (
            <dl className="grid gap-3 tabular-nums sm:grid-cols-2">
              <div><dt className="text-xs">Reported {warning.code === "total_mismatch" ? "total" : "value"}</dt><dd className="wrap-anywhere text-xl font-bold text-[var(--pd-navy)]">{amount(warning.reported, currency)}</dd></div>
              <div><dt className="text-xs">Calculated {warning.code === "total_mismatch" ? "total" : "value"}</dt><dd className="wrap-anywhere text-xl font-bold text-[var(--pd-navy)]">{amount(warning.calculated, currency)}</dd></div>
              <div className="border-t border-[var(--pd-warning-border)] pt-3 sm:col-span-2">
                <dt className="inline font-semibold">Difference</dt>{" "}<dd className="inline font-semibold">{amount(warning.difference, currency)}</dd>
              </div>
            </dl>
          )}
          {warning.sources.length > 0 && (
            <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {warning.sources.map((source, at) => <Place key={at} source={source} rows={rows} navigation={navigation}>
                {"Page " + source.page + (source.line ? ", line " + source.line : "") + " · View source"}
              </Place>)}
            </p>
          )}
        </section>
      ))}
      {review.length > 0 && <aside className="space-y-1 rounded-[var(--pd-radius-card)] bg-[var(--pd-soft)] p-5">
        <h3 className="font-display font-bold">Source-first extraction</h3>
        <p className="text-sm text-muted-foreground">The original printed value is preserved. Review the cited source before relying on it.</p>
      </aside>}
    </div>
  );
}

export function Fields({ extraction, rows, navigation }: { extraction: Extraction; rows: number; navigation: InspectorNavigation }) {
  const { title, parties, references, invoice, registration, annotations, sections, type } = extraction;
  return (
    <>
      <Panel title="Details">
        <dl className="divide-y">
          {title.value && <FieldRow name="Title" field={title} rows={rows} navigation={navigation} />}
          {invoice && (
            <>
              <FieldRow name={type === "credit_note" ? "Credit note number" : "Invoice number"} field={invoice.number} rows={rows} navigation={navigation} />
              <FieldRow name="Date" field={invoice.date} rows={rows} navigation={navigation} />
              <FieldRow name="Currency" field={invoice.currency} rows={rows} navigation={navigation} />
              {type === "credit_note" && <FieldRow name="Original invoice" field={invoice.originalInvoice} rows={rows} navigation={navigation} />}
            </>
          )}
          {registration && (
            <>
              <FieldRow name="Legal name" field={registration.legalName} rows={rows} navigation={navigation} />
              <FieldRow name="Trade name" field={registration.tradeName} rows={rows} navigation={navigation} />
              <FieldRow name="GSTIN" field={registration.gstin} rows={rows} navigation={navigation} />
              <FieldRow name="Status" field={registration.status} rows={rows} navigation={navigation} />
              <FieldRow name="Effective from" field={registration.effectiveFrom} rows={rows} navigation={navigation} />
              <FieldRow name="Constitution" field={registration.constitution} rows={rows} navigation={navigation} />
            </>
          )}
          {parties.map(({ role, name, gstin }, index) => (
            <div key={index} className="divide-y">
              <FieldRow name={capital(role)} field={name} rows={rows} navigation={navigation} />
              <FieldRow name={`${capital(role)} GSTIN`} field={gstin} rows={rows} navigation={navigation} />
            </div>
          ))}
          {references.map(({ label, field }, index) => <FieldRow key={index} name={label} field={field} rows={rows} navigation={navigation} />)}
        </dl>
      </Panel>
      {invoice && invoice.totals.length > 0 && <Totals totals={invoice.totals} rows={rows} navigation={navigation} />}
      {annotations.length > 0 && (
        <Panel title="Notes and marks">
          <ul className="divide-y text-sm">
            {annotations.map(({ text, source }, index) => (
              <li key={index} className="px-4 py-2 wrap-anywhere"><Place source={source} rows={rows} navigation={navigation}>{text ?? "Something here could not be read"}</Place> <span className="text-muted-foreground">Page {source.page}</span></li>
            ))}
          </ul>
        </Panel>
      )}
      {sections.length > 0 && (
        <Panel title="Sections" note={sections.length}>
          <ul className="max-h-96 divide-y overflow-auto text-sm">
            {sections.map(({ number, title: name, source }, index) => (
              <li key={index} className="px-4 py-1.5 wrap-anywhere"><Place source={source} rows={rows} navigation={navigation}>{[number, name].filter(Boolean).join(" ")}</Place> <span className="text-muted-foreground">Page {source.page}</span></li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Totals({ totals, rows, navigation }: { totals: Total[]; rows: number; navigation: InspectorNavigation }) {
  return (
    <Panel title="Totals">
      <dl className="divide-y text-sm">
        {totals.map(({ label, value, kind, review, source }, index) => (
          <div key={index} className="flex justify-between gap-4 px-4 py-2">
            <dt className="min-w-0 wrap-anywhere text-muted-foreground">{label}{kind === "page_subtotal" && ` (page ${source.page} only)`}</dt>
            <dd className="tabular-nums"><Place source={source} rows={rows} navigation={navigation}>{value}</Place>{review && <Badge variant="outline" className="ml-2">Check</Badge>}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const COLUMNS: [keyof Item & string, string, boolean][] = [
  ["description", "Description", false], ["sku", "Code", false], ["hsn", "HSN", false], ["quantity", "Quantity", true], ["unit", "Unit", false],
  ["unitPrice", "Price", true], ["discount", "Discount", true], ["taxRate", "Tax rate", true], ["amount", "Amount", true],
];

/** Every row of the document, fifty at a time. Nothing is left out: the parts add up to the full count. */
export function Rows({ extraction, rows, navigation }: { extraction: Extraction; rows: number; navigation: InspectorNavigation }) {
  const { invoice, register } = extraction;
  const numeric = new Set(["rate", "taxable", "tax", "gross"]);
  const table = register
    ? { title: "Register rows", heads: register.columns.map(({ name, role }) => ({ name, number: numeric.has(role ?? "") })), all: register.rows.map(({ id, source, cells }) => ({ id, source, cells, review: false })) }
    : invoice && invoice.items.length > 0 ? itemTable(invoice.items) : null;
  if (!table) return <p className="rounded-lg bg-[var(--pd-soft)] p-4 text-sm text-muted-foreground">No line items were extracted for this document.</p>;
  const from = (rows - 1) * ROWS_PER_PAGE, shown = table.all.slice(from, from + ROWS_PER_PAGE);
  return (
    <Panel title={table.title} note={table.all.length > ROWS_PER_PAGE ? `${from + 1} to ${from + shown.length} of ${table.all.length}` : table.all.length}>
      <Table>
        <TableHeader>
          <TableRow><TableHead className="pl-4">Row</TableHead>{table.heads.map(({ name, number }, index) => <TableHead key={index} className={number ? "text-right" : undefined}>{name}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {shown.map(({ id, source, cells, review }, index) => (
            <TableRow key={id}>
              <TableCell className="pl-4"><Place source={source} rows={rows} navigation={navigation} label={`Show row ${from + index + 1} on page ${source.page}`}>{from + index + 1}</Place>{review && <Badge variant="outline" className="ml-2">Check</Badge>}</TableCell>
              {cells.map((cell, at) => (
                <TableCell key={at} className={table.heads[at]?.number ? "text-right tabular-nums" : "min-w-24 whitespace-normal wrap-anywhere"}>
                  {cell ?? <span className="text-muted-foreground"><span aria-hidden>–</span><span className="sr-only">Not stated</span></span>}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {table.all.length > ROWS_PER_PAGE && (
        <nav aria-label="Parts of the table" className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-2 text-sm">
          {Array.from({ length: Math.ceil(table.all.length / ROWS_PER_PAGE) }, (_, index) => index + 1).map((part) => {
            const text = `${(part - 1) * ROWS_PER_PAGE + 1}–${Math.min(part * ROWS_PER_PAGE, table.all.length)}`;
            return part === rows ? <span key={part} aria-current="page" className="font-medium">{text}</span>
              : <Link key={part} href={inspectorHref({ page: table.all[(part - 1) * ROWS_PER_PAGE]!.source.page, line: null, box: null }, part, navigation)} scroll={false} prefetch={false} className="underline underline-offset-4">{text}</Link>;
          })}
        </nav>
      )}
    </Panel>
  );
}

function itemTable(items: Item[]) {
  // Columns this document doesn't have are left out. A gap in a column it does have is shown as a gap.
  const columns = COLUMNS.filter(([key]) => items.some((item) => item[key] !== null));
  const differs = items.some(({ review, calculatedAmount }) => review && calculatedAmount !== null);
  return {
    title: "Line items",
    heads: [...columns.map(([, name, number]) => ({ name, number })), ...(differs ? [{ name: "Calculated", number: true }] : [])],
    all: items.map((item) => ({ id: item.id, source: item.source, review: item.review, cells: [...columns.map(([key]) => item[key] as string | null), ...(differs ? [item.calculatedAmount] : [])] })),
  };
}
