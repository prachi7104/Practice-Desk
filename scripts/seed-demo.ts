// Creates the demo practices and accounts. Run once: npm run seed:demo
// Logins are written to .demo-credentials.json, which Git ignores.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/supabase/database.types.ts";
import { createWorld } from "./world.ts";

const FILE = ".demo-credentials.json";
if (existsSync(FILE)) throw new Error(`${FILE} already exists, so the demo data has been seeded. Delete the accounts first to start over.`);

const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");

const admin = createClient<Database>(url, key, { auth: { persistSession: false } });
const world = await createWorld(admin, (person) => `${person.toLowerCase()}@practice-desk.example`, () => randomBytes(12).toString("base64url"));
writeFileSync(FILE, JSON.stringify(Object.fromEntries(Object.entries(world.people).map(([who, { email, password }]) => [who, { email, password }])), null, 2));
console.log(`Seeded 2 practices, 4 workspaces and 5 accounts. Logins are in ${FILE}.`);
