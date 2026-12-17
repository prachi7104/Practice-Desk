import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROWS_PER_PAGE } from "@/lib/documents/place";
import type { Extraction, Item, Total, Warning } from "@/lib/extraction/schema";
import { FieldRow, Panel, Place } from "./parts";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function Warnings({ warnings, rows }: { warnings: Warning[]; rows: number }) {
  const review = warnings.filter(({ severity }) => severity === "review"), info = warnings.filter(({ severity }) => severity === "info");
  return (
    <Panel title="Things to check" note={review.length === 0 ? "None found" : String(review.length)}>
      {warnings.length > 0 && (
        <ul className="max-h-96 divide-y overflow-auto text-sm">
          {[...review, ...info].map((warning, index) => (
            <li key={index} className="space-y-1 px-4 py-2">
              <p className="wrap-anywhere">{warning.severity === "info" && <Badge variant="outline" className="mr-2">Note</Badge>}{warning.message}</p>
              {warning.calculated !== undefined && (
                <p className="text-muted-foreground">Printed {warning.reported}, calculated {warning.calculated}, difference {warning.difference}</p>
              )}
              {warning.sources.length > 0 && (
                <p className="flex flex-wrap gap-x-3">
                  {warning.sources.map((source, at) => <Place key={at} source={source} rows={rows}>{`Page ${source.page}${source.line ? `, line ${source.line}` : ""}`}</Place>)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Fields({ extraction, rows }: { extraction: Extraction; rows: number }) {
  const { title, parties, references, invoice, registration, annotations, sections, type } = extraction;
  return (
    <>
      <Panel title="Details">
        <dl className="divide-y">
          {title.value && <FieldRow name="Title" field={title} rows={rows} />}
          {invoice && (
            <>
              <FieldRow name={type === "credit_note" ? "Credit note number" : "Invoice number"} field={invoice.number} rows={rows} />
              <FieldRow name="Date" field={invoice.date} rows={rows} />
              <FieldRow name="Currency" field={invoice.currency} rows={rows} />
              {type === "credit_note" && <FieldRow name="Original invoice" field={invoice.originalInvoice} rows={rows} />}
            </>
          )}
          {registration && (
            <>
              <FieldRow name="Legal name" field={registration.legalName} rows={rows} />
              <FieldRow name="Trade name" field={registration.tradeName} rows={rows} />
              <FieldRow name="GSTIN" field={registration.gstin} rows={rows} />
              <FieldRow name="Status" field={registration.status} rows={rows} />
              <FieldRow name="Effective from" field={registration.effectiveFrom} rows={rows} />
              <FieldRow name="Constitution" field={registration.constitution} rows={rows} />
            </>
          )}
          {parties.map(({ role, name, gstin }, index) => (
            <div key={index} className="divide-y">
              <FieldRow name={capital(role)} field={name} rows={rows} />
              <FieldRow name={`${capital(role)} GSTIN`} field={gstin} rows={rows} />
            </div>
          ))}
          {references.map(({ label, field }, index) => <FieldRow key={index} name={label} field={field} rows={rows} />)}
        </dl>
      </Panel>
      {invoice && invoice.totals.length > 0 && <Totals totals={invoice.totals} rows={rows} />}
      {annotations.length > 0 && (
        <Panel title="Notes and marks">
          <ul className="divide-y text-sm">
            {annotations.map(({ text, source }, index) => (
              <li key={index} className="px-4 py-2 wrap-anywhere"><Place source={source} rows={rows}>{text ?? "Something here could not be read"}</Place> <span className="text-muted-foreground">Page {source.page}</span></li>
            ))}
          </ul>
        </Panel>
      )}
      {sections.length > 0 && (
        <Panel title="Sections" note={sections.length}>
          <ul className="max-h-96 divide-y overflow-auto text-sm">
            {sections.map(({ number, title: name, source }, index) => (
              <li key={index} className="px-4 py-1.5 wrap-anywhere"><Place source={source} rows={rows}>{[number, name].filter(Boolean).join(" ")}</Place> <span className="text-muted-foreground">Page {source.page}</span></li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Totals({ totals, rows }: { totals: Total[]; rows: number }) {
  return (
    <Panel title="Totals">
      <dl className="divide-y text-sm">
        {totals.map(({ label, value, kind, review, source }, index) => (
          <div key={index} className="flex justify-between gap-4 px-4 py-2">
            <dt className="min-w-0 wrap-anywhere text-muted-foreground">{label}{kind === "page_subtotal" && ` (page ${source.page} only)`}</dt>
            <dd className="tabular-nums"><Place source={source} rows={rows}>{value}</Place>{review && <Badge variant="outline" className="ml-2">Check</Badge>}</dd>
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
export function Rows({ extraction, rows }: { extraction: Extraction; rows: number }) {
  const { invoice, register } = extraction;
  const numeric = new Set(["rate", "taxable", "tax", "gross"]);
  const table = register
    ? { title: "Register rows", heads: register.columns.map(({ name, role }) => ({ name, number: numeric.has(role ?? "") })), all: register.rows.map(({ id, source, cells }) => ({ id, source, cells, review: false })) }
    : invoice && invoice.items.length > 0 ? itemTable(invoice.items) : null;
  if (!table) return null;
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
              <TableCell className="pl-4"><Place source={source} rows={rows} label={`Show row ${from + index + 1} on page ${source.page}`}>{from + index + 1}</Place>{review && <Badge variant="outline" className="ml-2">Check</Badge>}</TableCell>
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
              : <Link key={part} href={`?rows=${part}&page=${table.all[(part - 1) * ROWS_PER_PAGE]!.source.page}`} scroll={false} prefetch={false} className="underline underline-offset-4">{text}</Link>;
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
