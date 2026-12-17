import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { View } from "@/lib/documents/place";
import { inspectorHref, type InspectorNavigation } from "./navigation";
import type { PageView } from "@/lib/documents/queries";
import type { Table as PageTable } from "@/lib/processing/contract";
import Link from "next/link";
import { Panel } from "./parts";

const METHOD = { text: "Text from the file itself", vision: "Read from a picture by a model", mixed: "Partly read from pictures by a model" };

/** Everything on one page, in reading order. Each line can be shown on the original. */
export function Transcription({ page, view, navigation }: { page: PageView; view: View; navigation: InspectorNavigation }) {
  const { lines, tables } = page.content;
  return (
    <>
      <Panel title={`Text of page ${page.page}`} note={METHOD[page.method]}>
        {lines.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground">This page is blank.</p> : (
          <ol className="max-h-[32rem] overflow-auto py-2 font-mono text-xs leading-relaxed">
            {lines.map((line, index) => (
              <li key={index} className={view.line === index + 1 ? "bg-[var(--pd-warning-soft)]" : undefined} aria-current={view.line === index + 1 ? "true" : undefined}>
                <Link href={inspectorHref({ page: page.page, line: index + 1, box: line.box, approx: line.approx }, view.rows, navigation)} scroll={false} prefetch={false} className="flex gap-3 px-4 hover:bg-muted">
                  <span className="w-7 shrink-0 text-right text-muted-foreground select-none">{index + 1}</span>
                  <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">
                    {line.illegible ? <em>Could not be read</em> : line.text}{line.hand && !line.illegible && <span className="ml-2 text-muted-foreground">(added by hand)</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </Panel>
      {tables.map((table, index) => <PageTableView key={table.id} table={table} name={tables.length > 1 ? `Table ${index + 1} on page ${page.page}` : `Table on page ${page.page}`} page={page.page} view={view} navigation={navigation} />)}
    </>
  );
}

function PageTableView({ table, name, page, view, navigation }: { table: PageTable; name: string; page: number; view: View; navigation: InspectorNavigation }) {
  return (
    <Panel title={name} note={`${table.rows.length} ${table.rows.length === 1 ? "row" : "rows"}`}>
      <div className="max-h-[32rem] overflow-auto">
        <Table>
          <TableHeader><TableRow><TableHead className="pl-4"><span className="sr-only">Line</span></TableHead>{table.columns.map((column, index) => <TableHead key={index}>{column}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {table.rows.map((row, index) => (
              <TableRow key={index}>
                <TableCell className="pl-4"><Link href={inspectorHref({ page, line: row.line, box: row.box, approx: table.approx }, view.rows, navigation)} scroll={false} prefetch={false} aria-label={`Show line ${row.line}`} className="text-muted-foreground underline underline-offset-4">{row.line}</Link></TableCell>
                {row.cells.map((cell, at) => <TableCell key={at} className="whitespace-normal wrap-anywhere">{cell ?? <span className="text-muted-foreground"><span aria-hidden>–</span><span className="sr-only">Empty</span></span>}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
