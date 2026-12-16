import "server-only";
import { fromDatabase, notFound } from "@/lib/http/errors";

type Result<T> = { data: T | null; error: { code?: string; message?: string } | null };

/** The data from a database function, or the matching HTTP error. */
export function unwrap<T>({ data, error }: Result<T>): T {
  if (error) throw fromDatabase(error);
  return data as T;
}

/** For functions that return a table of one row. */
export function firstRow<T>(result: Result<T[]>): T {
  const [row] = unwrap(result);
  if (!row) throw notFound();
  return row;
}
