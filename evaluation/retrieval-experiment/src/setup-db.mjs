// Recreates the disposable loopback experiment database and applies every released migration verbatim,
// except the three statements that install pg_cron / pg_net (stubbed in sql/00_supabase_stubs.sql).
// Refuses to run against anything but 127.0.0.1:54399 / phase4_retrieval_experiment.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unitsSql } from "./units-sql.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const experiment = path.resolve(here, "..");
const bin = process.env.PG_BIN ?? "C:/Program Files/PostgreSQL/17/bin";
const host = "127.0.0.1", port = "54399", db = "phase4_retrieval_experiment";

const run = (exe, args, input) => execFileSync(path.join(bin, exe), ["-h", host, "-p", port, "-U", "postgres", ...args],
  { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const sql = (input) => run("psql.exe", ["-XqAt", "-v", "ON_ERROR_STOP=1", "-d", db], input);

run("dropdb.exe", ["--if-exists", db]);
run("createdb.exe", [db]);
sql(readFileSync(path.join(experiment, "sql/00_supabase_stubs.sql"), "utf8"));

const neutralized = [];
const migrations = readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
for (const file of migrations) {
  let text = readFileSync(path.join(root, "supabase/migrations", file), "utf8");
  text = text.replace(/^(create extension (if not exists )?(pg_cron|pg_net)[^;]*;|drop extension if exists pg_net;)$/gim, (m) => {
    neutralized.push(`${file}: ${m}`);
    return `-- [experiment stub] ${m}`;
  });
  sql(text);
}
sql(unitsSql(path.join(root, "supabase/migrations/20261218040000_retrieval.sql")));
for (const file of readdirSync(path.join(experiment, "sql")).filter((f) => /^[1-9].*\.sql$/.test(f)).sort()) {
  sql(readFileSync(path.join(experiment, "sql", file), "utf8"));
}
console.log(JSON.stringify({ migrations: migrations.length, last: migrations.at(-1), neutralized }, null, 2));
