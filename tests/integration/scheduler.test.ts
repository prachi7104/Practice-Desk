import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "../../scripts/world";
import { makePdf } from "../pdf";
import { addDocument, admin, anonymous, cleanUp, createTestWorld, rows, signIn, sql } from "./support";

// The real schedule waking the real deployment. Nothing here calls the app, so only the schedule can
// do the work. Run with APP_URL set to the deployment that `npm run scheduler:configure` was given.

describe.runIf(process.env.APP_URL?.startsWith("https://"))("the live scheduler", { timeout: 420_000 }, () => {
  let world: World;
  const queue = (pages: string[], owner: "ownerA" | "ownerB" = "ownerA") =>
    addDocument(world.people[owner].id, owner === "ownerA" ? world.workspaces.juniper : world.workspaces.cedar, makePdf(pages), { store: true });
  const text = () => `Steel ${randomUUID()}`;
  type Row = { id: string; status: string; attempts: number; error_code: string | null; seconds: number | null; chunks: number };
  async function finished(ids: string[], minutes = 4) {
    for (const end = Date.now() + minutes * 60_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 3000))) {
      const found = await rows<Row>(`select id, status::text, attempts, error_code, round(extract(epoch from ready_at - created_at))::int as seconds,
        (select count(*)::int from public.chunks c where c.document_id = d.id) as chunks from public.documents d where id in (${ids.map((id) => `'${id}'`).join()})`);
      if (found.every(({ status }) => status === "ready" || status === "failed")) return found;
    }
    throw new Error("The schedule did not finish the work");
  }
  beforeAll(async () => { world = await createTestWorld(); });
  afterAll(cleanUp);

  it("processes queued files with no browser open and no request to the app", async () => {
    const ids = [await queue([text(), "Two", "Three"]), await queue([text()]), await queue([text()], "ownerB")];
    const done = await finished(ids);
    console.log("Seconds from queued to Ready:", done.map(({ seconds }) => seconds).sort((a, b) => a! - b!));
    expect(done.map(({ status, attempts }) => [status, attempts])).toEqual(Array(3).fill(["ready", 1]));
    expect(done.reduce((sum, { chunks }) => sum + chunks, 0)).toBe(5);
  });

  it("overlapping wake-ups process each file once", async () => {
    const version = async () => (await rows<{ v: number }>(`select index_version::int as v from public.workspaces where id = '${world.workspaces.juniper}'`))[0]!.v;
    const before = await version();
    const ids = [];
    for (let index = 0; index < 5; index += 1) ids.push(await queue([text(), "Two"]));
    await sql(`select private.dispatch_worker() from generate_series(1, 5)`);
    const done = await finished(ids);
    expect(done.map(({ status, attempts, chunks }) => [status, attempts, chunks])).toEqual(Array(5).fill(["ready", 1, 2]));
    expect(await version()).toBe(before + 5);
  });

  it("picks up after a worker that died", async () => {
    const id = await queue([text()]);
    // A worker that took the job and vanished: its lease has run out and nobody is renewing it.
    await sql(`update private.jobs set state = 'running', attempts = 1, lease_token = gen_random_uuid(), lease_expires_at = now() - interval '1 second' where document_id = '${id}'`);
    const [done] = await finished([id], 6);
    console.log("Seconds to recover:", done!.seconds);
    expect(done).toMatchObject({ status: "ready", attempts: 2, chunks: 1 });
  });

  it("stays quiet when there is nothing to do", async () => {
    await sql(`update private.storage_cleanup set next_attempt_at = now() + interval '10 minutes' where next_attempt_at < now() + interval '10 minutes'`);
    expect(await rows(`select private.work_is_due() as due`)).toEqual([{ due: false }]);
    const [{ at }] = await rows<{ at: string }>(`select now()::text as at`) as [{ at: string }];
    await new Promise((resolve) => setTimeout(resolve, 130_000));
    const [ran] = await rows<{ n: number }>(`select count(*)::int as n from cron.job_run_details r join cron.job j using (jobid) where j.jobname = 'process-documents' and r.status = 'succeeded' and r.start_time > '${at}'`);
    expect(ran!.n).toBeGreaterThanOrEqual(2);
    expect(await rows(`select (select count(*)::int from net._http_response where created > '${at}') as sent, (select count(*)::int from net.http_request_queue) as waiting`)).toEqual([{ sent: 0, waiting: 0 }]);
  });

  it("its secret and requests are out of everyone's reach", async () => {
    const [secret] = await rows<{ ok: boolean }>(`select not exists (select 1 from net.http_request_queue q, vault.decrypted_secrets s where s.name = 'job_runner_secret' and q::text like '%' || s.decrypted_secret || '%')
      and not exists (select 1 from cron.job_run_details r, vault.decrypted_secrets s where s.name = 'job_runner_secret' and r::text like '%' || s.decrypted_secret || '%') as ok`);
    expect(secret!.ok).toBe(true);
    const { db } = await signIn(world.people.ownerA);
    for (const client of [anonymous(), db, admin]) {
      for (const [schema, table] of [["vault", "decrypted_secrets"], ["net", "http_request_queue"], ["net", "_http_response"], ["cron", "job"], ["private", "jobs"]]) {
        expect((await client.schema(schema as "public").from(table as "profiles").select("*")).error?.code).toBe("PGRST106");
      }
    }
  });
});
