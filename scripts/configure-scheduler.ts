import { spawnSync } from "node:child_process";

// Connects the database's once-a-minute schedule to the deployed worker, with a new shared secret.
// The database creates the secret and Vercel receives it on standard input, so it is never printed,
// written to a file or visible in a process list. Run it again to rotate.

const address = new URL("/api/internal/jobs/run", process.argv[2] ?? fail("Usage: npm run scheduler:configure -- https://your-app.vercel.app"));
if (address.protocol !== "https:") fail("The app's address must start with https://");

const store = (name: string, value: string) => `
  if exists (select 1 from vault.secrets where name = '${name}')
    then perform vault.update_secret((select id from vault.secrets where name = '${name}'), ${value});
    else perform vault.create_secret(${value}, '${name}');
  end if;`;
query(`do $$ begin
  ${store("worker_url", `'${address.href.replaceAll("'", "''")}'`)}
  ${store("job_runner_secret", "encode(extensions.gen_random_bytes(32), 'hex')")}
end $$`);

const [row] = JSON.parse(query("select decrypted_secret as secret from vault.decrypted_secrets where name = 'job_runner_secret'")) as { secret: string }[];
run("npx --yes vercel@69.2.0 env add JOB_RUNNER_SECRET production --sensitive --force --yes", row!.secret);
console.log("The new secret is stored in both places. Deploy now: until then the app refuses the scheduler.");

function query(sql: string) {
  const args = ["node_modules/supabase/dist/supabase.js", "db", "query", "--remote", "--yes", "--agent", "no", "--output-format", "json", sql];
  const { status, stdout } = spawnSync(process.execPath, args, { encoding: "utf8" });
  return status === 0 ? stdout : fail("The database refused. Check `npx supabase link`.");
}
function run(command: string, input: string) {
  // A shell is needed to find npx on Windows. The command is fixed text; only standard input varies.
  if (spawnSync(command, { input, encoding: "utf8", shell: true }).status !== 0) fail("Vercel refused. Check `npx vercel link`.");
}
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
