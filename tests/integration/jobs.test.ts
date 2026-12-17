import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Extraction } from "@/lib/extraction/schema";
import { ProcessingError, type Passage } from "@/lib/processing/contract";
import { reader as realReader, type Reader } from "@/lib/processing/reader";
import { createStore, type Job, type Store } from "@/lib/processing/store";
import { processJob, runWorker } from "@/lib/processing/worker";
import { createWorld, type World } from "../../scripts/world";
import { pageOf } from "../pages";
import { makePdf } from "../pdf";
import { addDocument, admin, cleanUp, createTestWorld, emailFor, newPassword, ownsQueue, rows, signIn, sql, type Session } from "./support";

// The queue itself, over many real database connections. These claim from the one shared queue, so they
// run only where no live worker does: the throwaway database in CI, or with ISOLATED_JOBS=1.

describe.runIf(ownsQueue)("the job queue", () => {
  let world: World, other: World;
  let reader: Session;
  const store = createStore();
  const pdf = (...pages: string[]) => makePdf(pages.length ? pages : [`Steel ${randomUUID()}`]);
  const add = (w = world, bytes = pdf(), keep = false) => addDocument(w.people.ownerA.id, w.workspaces.juniper, bytes, { store: keep });
  const status = async (id: string) => (await rows<{ status: string; failed_stage: string | null; error_code: string | null; attempts: number; pages_done: number; state: string }>(
    `select d.status::text, d.failed_stage::text, d.error_code, d.attempts, d.pages_done, j.state::text from public.documents d join private.jobs j on j.document_id = d.id where d.id = '${id}'`))[0]!;
  const version = async (w = world) => (await rows<{ v: number }>(`select index_version::int as v from public.workspaces where id = '${w.workspaces.juniper}'`))[0]!.v;
  const dueNow = (id: string) => sql(`update private.jobs set next_attempt_at = now() where document_id = '${id}'`);
  const loseWorker = (id: string) => sql(`update private.jobs set lease_expires_at = now() - interval '1 second' where document_id = '${id}'`);
  const page = (text: string) => pageOf(text);
  const passage = (text: string): Passage => ({ seq: 1, page: 1, line_start: 1, line_end: 1, kind: "text", section: null, text });
  const extraction: Extraction = { version: 1, type: "other", title: { value: null, review: false, source: null }, parties: [], references: [], invoice: null, registration: null, register: null, sections: [], annotations: [], warnings: [] };
  /** Reads with the real code, but fails on chosen calls. Only tests use this. */
  const flaky = (shouldFail: (page: number) => Error | null): Reader => ({
    open: async (file, options) => {
      const document = await realReader.open(file, options);
      return { ...document, readPage: async (number, until) => { const error = shouldFail(number); if (error) throw error; return document.readPage(number, until); } };
    },
  });
  const rejection = (work: Promise<unknown>) => work.then(() => "accepted", (error: Error) => error.name);

  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    world = await createTestWorld();
    other = await createWorld(admin, (person) => emailFor(`second-${person}`), newPassword);
    reader = await signIn(world.people.accountant);
  });
  afterAll(cleanUp);
  beforeEach(async () => {
    // Whatever earlier tests left waiting must not be claimed by the next one.
    await sql(`delete from public.documents where firm_id in ('${world.firms.a}', '${world.firms.b}', '${other.firms.a}', '${other.firms.b}')`);
    expect(await rows(`select 1 from private.jobs where state in ('queued', 'running', 'retry_wait')`)).toEqual([]);
  });

  it("runs at most two jobs, and one per practice, however many workers ask at once", async () => {
    for (const w of [world, world, world, other, other]) await add(w);
    await addDocument(world.people.ownerB.id, world.workspaces.cedar, pdf());
    const claims = (await Promise.all(Array.from({ length: 12 }, () => store.claim()))).filter((job) => job !== null);
    expect(claims).toHaveLength(2);
    const firms = await rows<{ firm_id: string }>(`select firm_id from private.jobs where state = 'running'`);
    expect(new Set(firms.map((row) => row.firm_id)).size).toBe(2);
    expect(new Set(claims.map((job) => job.documentId)).size).toBe(2);
  });

  it("serves practices in turn, so a large batch does not starve a small one", async () => {
    const busy = [await add(world), await add(world), await add(world)];
    const small = await add(other);
    const order: string[] = [];
    for (let job = await store.claim(); job; job = await store.claim()) {
      order.push(job.documentId);
      await store.fail(job, "permanent", "pdf_damaged", {});
    }
    expect(order.slice(0, 2).sort()).toEqual([busy[0]!, small].sort());
    expect(order.slice(2)).toEqual(busy.slice(1));
  });

  it("a worker that lost its lease can do nothing, and the next one continues from its pages", async () => {
    const id = await add();
    const first = (await store.claim())!;
    await store.setStage(first, "extraction", 2);
    await store.savePage(first, 1, page("from the first worker"));
    await loseWorker(id);
    const attempts = (job: Job) => Promise.all([
      store.renew(job), store.setStage(job, "indexing"), store.savePage(job, 2, page("late")), store.loadPages(job),
      store.saveExtraction(job, extraction, []), store.savePassages(job, [passage("late")]), store.publish(job, 1, 0), store.fail(job, "permanent", "late", {}), store.yield(job),
      store.ledger(job).reserve("m", 1),
    ].map(rejection));
    expect(await attempts(first)).toEqual(Array(10).fill("LeaseLostError"));

    expect(await store.claim()).toBeNull(); // counted as a failed attempt, so it waits first
    expect(await status(id)).toMatchObject({ status: "queued", state: "retry_wait", error_code: "worker_lost", attempts: 1 });
    await dueNow(id);
    const second = (await store.claim())!;
    expect(second).toMatchObject({ documentId: id, attempt: 2, pagesSaved: [1] });
    expect(await attempts(first)).toEqual(Array(10).fill("LeaseLostError")); // still shut out while the new lease is live
    expect((await store.loadPages(second)).map((row) => row.content.lines[0]!.text)).toEqual(["from the first worker"]);
  });

  it("renewing keeps a lease alive", async () => {
    const id = await add();
    const job = (await store.claim())!;
    await sql(`update private.jobs set lease_expires_at = now() + interval '20 seconds' where document_id = '${id}'`);
    await store.renew(job);
    const [row] = await rows<{ left: number }>(`select extract(epoch from lease_expires_at - now())::int as left from private.jobs where document_id = '${id}'`);
    expect(row!.left).toBeGreaterThan(150);
  });

  it("running out of time is not a failure, and the next run reads only what is left", async () => {
    const id = await add(world, pdf("One", "Two", "Three"), true);
    const read: number[] = [];
    const counting = flaky((number) => { read.push(number); return null; });
    const job = (await store.claim())!;
    // Time runs out just after page 1 is saved.
    const tight = { ...store, savePage: async (...args: Parameters<typeof store.savePage>) => { await store.savePage(...args); throw new (await import("@/lib/processing/contract")).OutOfTimeError(); } };
    expect(await processJob({ store: tight, reader: counting, modelFor: () => { throw new Error("no model"); } }, job, Date.now())).toEqual({ result: "yielded" });
    expect(await status(id)).toMatchObject({ status: "queued", state: "queued", attempts: 0, pages_done: 1, error_code: null });
    expect(await runWorker({ reader: counting })).toEqual([{ result: "ready" }]);
    expect(read).toEqual([1, 2, 3]);
  });

  it("recovers from a temporary failure without repeating or duplicating anything", async () => {
    const before = await version();
    const id = await add(world, pdf("One", "Two", "Three"), true);
    let broken = true;
    const extractor = flaky((number) => (broken && number === 2 ? new ProcessingError("transient", "page_timeout", { page: 2 }) : null));
    expect(await runWorker({ reader: extractor })).toMatchObject([{ result: "failed", kind: "transient" }]);
    expect(await status(id)).toMatchObject({ status: "queued", state: "retry_wait", attempts: 1, pages_done: 1, error_code: "page_timeout" });
    const [wait] = await rows<{ s: number }>(`select extract(epoch from next_attempt_at - now())::int as s from private.jobs where document_id = '${id}'`);
    expect(wait!.s).toBeGreaterThan(15);
    expect(wait!.s).toBeLessThanOrEqual(30);
    broken = false;
    await dueNow(id);
    expect(await runWorker({ reader: extractor })).toEqual([{ result: "ready" }]);
    expect(await rows(`select (select count(*)::int from public.document_pages where document_id = '${id}') as pages, (select count(*)::int from public.chunks where document_id = '${id}') as chunks`)).toMatchObject([{ pages: 3 }]);
    expect(await version()).toBe(before + 1);
  });

  it("stops after three temporary failures, waiting longer each time; a manual retry starts afresh", async () => {
    const id = await add(world, pdf("One", "Two"), true);
    const extractor = flaky((number) => (number === 2 ? new Error("provider fell over") : null));
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await runWorker({ reader: extractor });
      const [row] = await rows<{ s: number }>(`select extract(epoch from next_attempt_at - now())::int as s from private.jobs where document_id = '${id}'`);
      waits.push(row!.s);
      if (attempt < 3) await dueNow(id);
    }
    expect(waits[0]).toBeGreaterThan(15);
    expect(waits[1]).toBeGreaterThan(90);
    expect(await status(id)).toMatchObject({ status: "failed", state: "failed", failed_stage: "extraction", attempts: 3, error_code: "unexpected" });
    expect(await store.claim()).toBeNull();

    const retries = await Promise.all(Array.from({ length: 6 }, () => admin.rpc("retry_document", { p_actor: world.people.accountant.id, p_document: id })));
    expect(retries.map(({ error }) => error?.message ?? "started").sort()).toEqual([...Array(5).fill("not_finished"), "started"]);
    const read: number[] = [];
    expect(await runWorker({ reader: flaky((number) => { read.push(number); return null; }) })).toEqual([{ result: "ready" }]);
    expect(read).toEqual([2]); // page 1 survived all of it
  });

  it("a permanent failure is final at once", async () => {
    const id = await add(world, Buffer.from(`%PDF-1.4 broken ${randomUUID()}`), true);
    expect(await runWorker()).toEqual([{ result: "failed", kind: "permanent", code: "pdf_damaged" }]);
    expect(await status(id)).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("being asked to wait uses no attempt, but cannot go on past a day", async () => {
    const id = await add();
    const defer = async () => { await dueNow(id); await store.fail((await store.claim())!, "deferred", "quota_exhausted", { waitSeconds: 3600 }); return status(id); };
    for (let round = 0; round < 5; round += 1) expect(await defer()).toMatchObject({ state: "retry_wait", attempts: 0 });
    await sql(`update private.jobs set deadline_at = now() + interval '30 minutes' where document_id = '${id}'`);
    expect(await defer()).toMatchObject({ status: "failed", error_code: "waited_too_long" });
  });

  it("a job nobody could run for a day fails instead of waiting for ever", async () => {
    const id = await add();
    await sql(`update private.jobs set deadline_at = now() where document_id = '${id}'`);
    expect(await store.claim()).toBeNull();
    expect(await status(id)).toMatchObject({ status: "failed", error_code: "waited_too_long" });
  });

  it("publishes a whole document or nothing, and the failure is reported as indexing", async () => {
    const before = await version();
    const id = await add(world, pdf("One", "Two"), true);
    const broken = { ...store, savePassages: (job: Job, passages: Passage[]) => store.savePassages(job, passages.map((one) => ({ ...one, seq: one.seq * 2 }))) } as Store;
    expect(await runWorker({ store: broken })).toMatchObject([{ result: "failed", code: "incomplete_output" }]);
    expect(await status(id)).toMatchObject({ status: "queued", state: "retry_wait" });
    expect(await version()).toBe(before);
    // Pages and half an index exist by now, and nobody can see them.
    expect((await rows(`select 1 from public.chunks where document_id = '${id}'`)).length).toBeGreaterThan(0);
    for (const table of ["document_pages", "chunks"] as const) expect((await reader.db.from(table).select("page_no").eq("document_id", id)).data).toEqual([]);

    for (let attempt = 2; attempt <= 3; attempt += 1) { await dueNow(id); await runWorker({ store: broken }); }
    expect(await status(id)).toMatchObject({ status: "failed", failed_stage: "indexing" });
    await admin.rpc("retry_document", { p_actor: world.people.ownerA.id, p_document: id });
    expect(await runWorker()).toEqual([{ result: "ready" }]);
    const seqs = (await reader.db.from("chunks").select("seq").eq("document_id", id).order("seq")).data!.map(({ seq }) => seq);
    expect(seqs).toEqual(seqs.map((_, at) => at + 1));
    expect((await reader.db.from("extractions").select("type").eq("document_id", id)).data).toEqual([{ type: "other" }]);
    expect(await version()).toBe(before + 1);
  });

  it("refuses to publish with a page missing", async () => {
    const id = await add();
    const job = (await store.claim())!;
    await store.setStage(job, "extraction", 3);
    for (const number of [1, 3]) await store.savePage(job, number, page("x"));
    await store.setStage(job, "indexing");
    await store.saveExtraction(job, extraction, []);
    await store.savePassages(job, [passage("x")]);
    await expect(store.publish(job, 1, 0)).rejects.toMatchObject({ code: "incomplete_output" });
    expect((await status(id)).status).toBe("processing");
  });

  it("finished documents stay readable while others are processed or fail", async () => {
    const done = await add(world, pdf("Already here"), true);
    await runWorker();
    await add();
    await store.claim();
    expect((await reader.db.from("chunks").select("text").eq("document_id", done)).data).toEqual([{ text: "Already here" }]);
    expect((await reader.db.from("documents").select("status").order("created_at")).data).toEqual([{ status: "ready" }, { status: "processing" }]);
  });

  it("the database refuses rows that mix practices, clients or documents", async () => {
    const id = await add();
    const { juniper, meridian } = world.workspaces;
    const pageRow = (firm: string, workspace: string, document: string) => `insert into public.document_pages (firm_id, workspace_id, document_id, generation, page_no, method, extractor, width, height, content)
      values ('${firm}', '${workspace}', '${document}', 1, 1, 'text', 'x', 1, 1, '{}')`;
    const chunkRow = (workspace: string) => `insert into public.chunks (firm_id, workspace_id, document_id, generation, seq, page_no, line_start, line_end, text) values ('${world.firms.a}', '${workspace}', '${id}', 1, 1, 1, 1, 1, 'x')`;
    const documentRow = (firm: string, workspace: string) => `insert into public.documents (firm_id, workspace_id, filename, media_type, size_bytes, sha256, storage_path) values ('${firm}', '${workspace}', 'a', 'application/pdf', 1, sha256('x'), '${randomUUID()}')`;
    for (const statement of [pageRow(world.firms.a, meridian, id), pageRow(world.firms.b, juniper, id), pageRow(world.firms.a, juniper, randomUUID()), chunkRow(meridian), chunkRow(juniper), documentRow(world.firms.b, juniper),
      `insert into private.jobs (firm_id, workspace_id, document_id, deadline_at) values ('${world.firms.a}', '${meridian}', '${randomUUID()}', now())`]) {
      await expect(sql(statement)).rejects.toThrow("violates foreign key constraint");
    }
    await expect(sql(`insert into private.jobs (firm_id, workspace_id, document_id, deadline_at) values ('${world.firms.a}', '${juniper}', '${id}', now())`)).rejects.toThrow("violates unique constraint");
    await expect(sql(`update public.documents set status = 'ready' where id = '${id}'`)).rejects.toThrow("violates check constraint");
  });

  describe("cleanup", () => {
    const track = (path: string, token: string) => sql(`insert into private.storage_cleanup (path, firm_id, held_bytes, token_expires_at, next_attempt_at) values ('${path}', '${world.firms.a}', 5, ${token}, now())`);
    const entry = (path: string) => rows<{ attempts: number; held: number; last_error: string | null; wait: number }>(
      `select attempts, held_bytes::int as held, last_error, extract(epoch from next_attempt_at - now())::int as wait from private.storage_cleanup where path = '${path}'`);
    const bucket = admin.storage.from("documents");
    const holds = async (path: string) => (await bucket.download(path)).data?.size ?? null;
    const put = (path: string) => bucket.upload(path, "hello", { contentType: "application/pdf" });

    it("blocks a path while its token lives, then deletes it", async () => {
      const path = `incoming/${world.firms.a}/${randomUUID()}`;
      await put(path);
      await track(path, "now() + interval '2 hours'");
      await runWorker();
      expect(await holds(path)).toBe(1);
      expect((await entry(path))[0]).toMatchObject({ held: 0, attempts: 0 });
      expect((await entry(path))[0]!.wait).toBeGreaterThan(10_000); // not before the token is dead, plus an hour
      await sql(`update private.storage_cleanup set token_expires_at = now() - interval '61 minutes', next_attempt_at = now() where path = '${path}'`);
      await runWorker();
      expect(await holds(path)).toBeNull();
      expect(await entry(path)).toEqual([]);
    });

    it("keeps its record and tries again later when Storage fails", async () => {
      const path = `files/${world.firms.a}/${randomUUID()}`;
      await put(path);
      await track(path, "null");
      const down = { ...store, removeObject: async (name: string) => void (await admin.rpc("fail_cleanup", { p_path: name, p_error: "StorageUnknownError" })) };
      await runWorker({ store: down });
      expect((await entry(path))[0]).toMatchObject({ attempts: 1, held: 5, last_error: "StorageUnknownError" });
      expect((await entry(path))[0]!.wait).toBeGreaterThan(60);
      await runWorker(); // not due yet
      expect(await holds(path)).toBe(5);
      await sql(`update private.storage_cleanup set next_attempt_at = now() where path = '${path}'`);
      await runWorker();
      expect([await holds(path), await entry(path)]).toEqual([null, []]);
    });

    it("never touches a live document, and removes a deleted one's file", async () => {
      const id = await add(world, pdf(), true);
      const [{ path }] = (await rows<{ path: string }>(`select storage_path as path from public.documents where id = '${id}'`)) as [{ path: string }];
      await track(path, "null"); // as if something had queued it by mistake
      await runWorker();
      expect(await holds(path)).toBeGreaterThan(1);
      await sql(`delete from private.storage_cleanup where path = '${path}'`);
      await sql(`delete from public.documents where id = '${id}'`);
      await runWorker();
      expect(await holds(path)).toBeNull();
    });

    it("recovers a server that stopped between copying a file and recording it", async () => {
      const who = { p_actor: world.people.ownerA.id, p_workspace: world.workspaces.juniper };
      const file = { p_sha256_hex: randomUUID().replaceAll("-", "").repeat(2), p_size: 5, p_media_type: "application/pdf" };
      const { data: upload } = await admin.rpc("init_upload", { ...who, p_filename: "a.pdf", p_media_type: "application/pdf", p_size: 5 });
      const p_upload = upload![0]!.upload_id;
      const { data: staged } = await admin.rpc("stage_upload", { ...who, ...file, p_upload });
      const path = staged![0]!.path;
      await put(path);
      await sql(`update private.storage_cleanup set next_attempt_at = now() where path = '${path}'`);
      await runWorker();
      expect(await holds(path)).toBeNull();
      // The same reservation can still be finished, but never with the copy that was removed.
      expect((await admin.rpc("finalize_upload", { ...who, ...file, p_upload, p_path: path })).error?.message).toBe("upload_expired");
      expect((await admin.rpc("stage_upload", { ...who, ...file, p_upload })).data![0]!.path).not.toBe(path);
    });

    it("an abandoned upload expires, and stops holding storage", async () => {
      const { data } = await admin.rpc("init_upload", { p_actor: world.people.ownerA.id, p_workspace: world.workspaces.juniper, p_filename: "a.pdf", p_media_type: "application/pdf", p_size: 5 });
      const { upload_id, path } = data![0]!;
      expect((await entry(path))[0]).toMatchObject({ held: 10_485_760 });
      await sql(`update private.storage_cleanup set next_attempt_at = now() where path = '${path}'`);
      await runWorker();
      expect(await rows(`select state::text from private.uploads where id = '${upload_id}'`)).toEqual([{ state: "expired" }]);
      expect((await entry(path))[0]).toMatchObject({ held: 0 });
    });
  });

  it("asks for the worker only when there is something to do", async () => {
    const due = async () => (await rows<{ due: boolean }>(`select private.work_is_due() as due`))[0]!.due;
    await sql(`update private.storage_cleanup set next_attempt_at = now() + interval '1 hour' where next_attempt_at <= now()`);
    expect(await due()).toBe(false);
    const first = await add(), second = await add();
    expect(await due()).toBe(true);
    await store.claim();
    expect(await due()).toBe(false); // the second file waits for the first: one per practice
    await loseWorker(first);
    expect(await due()).toBe(true);
    await sql(`delete from public.documents where id in ('${first}', '${second}')`);
  });
});
