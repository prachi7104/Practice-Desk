// Loopback-only database access for the experiment. Refuses any host other than 127.0.0.1:54399.
import { createHash } from "node:crypto";
import pg from "pg";

export const DATABASE = { host: "127.0.0.1", port: 54399, database: "phase4_retrieval_experiment", user: "postgres" };

export async function connect() {
  if (DATABASE.host !== "127.0.0.1" || !DATABASE.database.includes("phase4")) throw new Error("loopback experiment database only");
  const client = new pg.Client(DATABASE);
  await client.connect();
  return client;
}
export type Db = pg.Client;

/** Calls a service_role RPC the way the server does (role switched for one statement block). */
export async function asService<T>(db: Db, text: string, values: unknown[]): Promise<T> {
  await db.query("set role service_role");
  try {
    const result = await db.query(text, values);
    return result.rows[0] ? Object.values(result.rows[0])[0] as T : (undefined as T);
  } finally {
    await db.query("reset role");
  }
}

/** Deterministic UUID for a fixture identity, so unit ids, vectors and judgments are stable across rebuilds. */
export function stableId(name: string) {
  const h = createHash("sha256").update(`practice-desk-retrieval-experiment:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
