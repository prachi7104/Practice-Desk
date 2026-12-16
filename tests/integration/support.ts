import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createWorld } from "../../scripts/world";

const PROJECT = "uklwdmjdqydhudikczws";
const env = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} is not set`); })();
const url = env("NEXT_PUBLIC_SUPABASE_URL");
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost):/.test(url);
// These tests create and delete users. They only ever run against this project or a local stack.
if (!isLocal && url !== `https://${PROJECT}.supabase.co`) throw new Error(`Refusing to run against ${url}`);

const stateless = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient<Database>(url, env("SUPABASE_SECRET_KEY"), stateless);
export const anonymous = () => createClient<Database>(url, env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), stateless);

const run = `pd-test-${randomBytes(4).toString("hex")}`;
export const emailFor = (who: string) => `${run}-${who.toLowerCase()}@practice-desk.example`;
export const newPassword = () => randomBytes(18).toString("base64url");
export const createTestWorld = () => createWorld(admin, emailFor, newPassword);

/** Runs SQL as the database owner, to prove constraints hold even without RLS in the way. */
export async function sql(statement: string): Promise<string> {
  const target = isLocal ? [] : [`--remote=${PROJECT}`];
  const args = ["node_modules/supabase/dist/supabase.js", "db", "query", ...target, "--yes", "--agent", "no", "--output-format", "json", statement];
  try {
    return (await promisify(execFile)(process.execPath, args)).stdout;
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string };
    throw new Error(stdout + stderr); // names the violated constraint, which the tests assert on
  }
}

/** The rows a query returns. */
export async function rows<T = Record<string, unknown>>(query: string): Promise<T[]> {
  return JSON.parse(await sql(query));
}

/** Deletes only what this run created. */
export async function cleanUp() {
  await sql(`delete from public.firms where created_by in (select id from auth.users where email like '${run}-%')`);
  await sql(`delete from auth.users where email like '${run}-%'`);
}

type Login = { email: string; password: string };

/** An ordinary user's session, exactly as a browser holds it: used both directly and as cookies. */
export async function signIn({ email, password }: Login) {
  const jar = new Map<string, string>();
  const db = createServerClient<Database>(url, env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (updates) => updates.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const cookie = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  return { db, cookie, http: (path: string, init?: Init) => http(path, { ...init, cookie: cookie() }) };
}
export type Session = Awaited<ReturnType<typeof signIn>>;

type Init = { method?: string; body?: unknown; cookie?: string; origin?: string | null };

/** A request to the running app. Same-origin by default, like the app's own pages. */
export async function http(path: string, { method = "GET", body, cookie, origin }: Init = {}) {
  const app = env("APP_URL");
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  if (origin !== null) headers.origin = origin ?? app;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(app + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  const text = await response.text();
  const data = response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null;
  return { status: response.status, headers: response.headers, text, data };
}
