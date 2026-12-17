import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signRun } from "@/lib/processing/scheduler-signature";
import type { World } from "../../scripts/world";
import { damagedPdf, makeJpeg, makePdf, makePng } from "../pdf";
import { admin, anonymous, cleanUp, createTestWorld, http, rows, signIn, sql, type Session } from "./support";

// Uploads and reading, through the running app and real Storage, exactly as a browser does it.

let world: World;
const as = {} as Record<"ownerA" | "adminA" | "accountant" | "client" | "ownerB", Session>;
beforeAll(async () => {
  world = await createTestWorld();
  for (const person of ["ownerA", "adminA", "accountant", "client", "ownerB"] as const) as[person] = await signIn(world.people[person]);
});
afterAll(cleanUp);

// The "x" keeps a segment such as "50e43ded" from being parsed as a number in a text search query.
const unique = () => `Steel x${randomUUID()}`;
const put = async (url: string, bytes: Buffer, type = "application/pdf", headers = {}) =>
  (await fetch(url, { method: "PUT", headers: { "Content-Type": type, ...headers }, body: new Uint8Array(bytes) })).ok;
const init = (who: Session, workspace: string, size: number, filename = "file.pdf", mediaType = "application/pdf") =>
  who.http(`/api/workspaces/${workspace}/uploads/init`, { method: "POST", body: { filename, mediaType, size } });
const finalize = (who: Session, workspace: string, uploadId: string) => who.http(`/api/workspaces/${workspace}/uploads/finalize`, { method: "POST", body: { uploadId } });

const cancel = (who: Session, workspace: string, uploadId: string) => who.http(`/api/workspaces/${workspace}/uploads/cancel`, { method: "POST", body: { uploadId } });

async function send(who: Session, workspace: string, bytes: Buffer, filename?: string, mediaType?: string) {
  const reserved = await init(who, workspace, bytes.length, filename, mediaType);
  expect(reserved.status).toBe(201);
  expect(await put(reserved.data.uploadUrl, bytes, mediaType)).toBe(true);
  return reserved.data as { uploadId: string; uploadUrl: string };
}
async function upload(who: Session, workspace: string, bytes: Buffer, filename?: string, mediaType?: string) {
  const { uploadId } = await send(who, workspace, bytes, filename, mediaType);
  return finalize(who, workspace, uploadId);
}
/** Waits for the app to finish on its own. Nothing here pushes the job along. */
async function settled(who: Session, id: string) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const { data } = await who.http(`/api/documents/${id}`);
    if (data.document.status === "ready" || data.document.status === "failed") return data;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("The document never finished");
}
const juniper = () => world.workspaces.juniper;

describe("from upload to Ready", () => {
  it("returns an id at once, then reads every page and publishes", async () => {
    const before = await rows<{ v: number }>(`select index_version::int as v from public.workspaces where id = '${juniper()}'`);
    const word = unique();
    const result = await upload(as.client, juniper(), makePdf([word, "Second page", "Third page"]), "steel invoice.pdf");
    expect(result.status).toBe(202);
    expect(result.data).toMatchObject({ duplicate: false, document: { filename: "steel invoice.pdf" } });
    const id = result.data.document.id;

    const done = await settled(as.client, id);
    expect(done.document).toMatchObject({ status: "ready", pageCount: 3, pagesDone: 3, problem: null });
    const exported = await as.client.http(`/api/documents/${id}/export`);
    expect(exported.headers.get("content-disposition")).toBe('attachment; filename="steel_invoice.json"');
    const everything = JSON.parse(exported.text);
    expect(everything.pages.map((page: { content: { lines: { text: string }[] } }) => page.content.lines[0]!.text)).toEqual([word, "Second page", "Third page"]);
    expect(everything.extraction).toMatchObject({ version: 1, type: "other" });
    const image = await as.client.http(`/api/documents/${id}/pages/2/image`);
    expect([image.status, image.headers.get("content-type"), image.headers.get("cache-control")]).toEqual([200, "image/jpeg", "private, max-age=300"]);
    expect((await as.client.http(`/api/documents/${id}/pages/4/image`)).status).toBe(404);
    const found = await as.accountant.db.from("chunks").select("document_id, page_no").textSearch("search", word.split(" ")[1]!.split("-")[0]!);
    expect(found.data).toEqual([{ document_id: id, page_no: 1 }]);
    expect(await rows(`select index_version::int as v from public.workspaces where id = '${juniper()}'`)).toEqual([{ v: before[0]!.v + 1 }]);

    const page = await as.client.http(`/w/${juniper()}/documents/${id}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain(word);
    expect((await as.ownerA.http(`/w/${world.workspaces.meridian}/documents/${id}`)).status).toBe(404); // right document, wrong client
  });

  it("a damaged file fails with a reason and does not hold up a good one", async () => {
    const [bad, good] = await Promise.all([
      upload(as.accountant, juniper(), damagedPdf(randomUUID()), "damaged.pdf"),
      upload(as.accountant, juniper(), makePdf([unique()]), "good.pdf"),
    ]);
    expect([bad.status, good.status]).toEqual([202, 202]);
    const [failed, ready] = await Promise.all([settled(as.accountant, bad.data.document.id), settled(as.accountant, good.data.document.id)]);
    expect(failed).toMatchObject({ document: { status: "failed", failedStage: "extraction", attempts: 1, problem: { code: "pdf_damaged" } } });
    expect((await as.accountant.http(`/api/documents/${bad.data.document.id}/export`)).status).toBe(409);
    expect(ready.document.status).toBe("ready");
  });

  it("pictures with nothing to read fail with a reason, without calling a model", async () => {
    for (const [bytes, type, code] of [[makePng(randomUUID()), "image/png", "no_text"], [makeJpeg(randomUUID()), "image/jpeg", "image_damaged"]] as const) {
      const result = await upload(as.accountant, juniper(), bytes, "photo", type);
      expect(result.status).toBe(202);
      expect((await settled(as.accountant, result.data.document.id)).document).toMatchObject({ status: "failed", mediaType: type, problem: { code } });
    }
  });
});

describe("who may do what", () => {
  it("unassigned colleagues and other practices get 404 from every route", async () => {
    const bytes = makePdf([unique()]);
    const { uploadId } = await send(as.ownerA, world.workspaces.meridian, bytes);
    const id = (await finalize(as.ownerA, world.workspaces.meridian, uploadId)).data.document.id;
    for (const who of [as.accountant, as.client, as.ownerB]) {
      const answers = await Promise.all([
        init(who, world.workspaces.meridian, 10), finalize(who, world.workspaces.meridian, uploadId),
        who.http(`/api/workspaces/${world.workspaces.meridian}/documents`), who.http(`/api/documents/${id}`),
        who.http(`/api/documents/${id}/source`), who.http(`/api/documents/${id}/retry`, { method: "POST" }),
        who.http(`/api/documents/${id}/export`), who.http(`/api/documents/${id}/pages/1/image`),
      ]);
      expect(answers.map(({ status }) => status)).toEqual(Array(8).fill(404));
      for (const table of ["documents", "document_pages", "chunks", "extractions", "facts"] as const) {
        const column = table === "documents" ? "id" : "document_id";
        expect((await who.db.from(table).select("firm_id").eq(column as "firm_id", id)).data).toEqual([]);
      }
    }
    for (const path of [`/api/documents/${id}`, `/api/documents/${id}/source`, `/api/documents/${id}/export`, `/api/documents/${id}/pages/1/image`, `/api/workspaces/${world.workspaces.meridian}/documents`]) expect((await http(path)).status).toBe(401);
  });

  it("a reservation belongs to the person and client it was made for", async () => {
    const { uploadId } = await send(as.accountant, juniper(), makePdf([unique()]));
    expect((await finalize(as.client, juniper(), uploadId)).status).toBe(404);
    expect((await finalize(as.ownerA, juniper(), uploadId)).status).toBe(404);
    expect((await finalize(as.accountant, juniper(), uploadId)).status).toBe(202);
  });

  it("client users cannot retry; staff can, but only a failed document", async () => {
    const bad = (await upload(as.client, juniper(), damagedPdf(randomUUID()))).data.document.id;
    await settled(as.client, bad);
    const retry = (who: Session) => who.http(`/api/documents/${bad}/retry`, { method: "POST" });
    expect((await retry(as.client)).status).toBe(403);
    const attempts = await Promise.all([retry(as.accountant), retry(as.adminA), retry(as.ownerA)]);
    expect(attempts.filter(({ status }) => status === 202).length).toBeGreaterThanOrEqual(1);
    expect(attempts.every(({ status }) => status === 202 || status === 409)).toBe(true);
    expect((await settled(as.client, bad)).document).toMatchObject({ status: "failed", attempts: 1 });
    expect(await rows(`select count(*)::int as n from private.jobs where document_id = '${bad}'`)).toEqual([{ n: 1 }]);
  });

  it("access removed between uploading and finalizing is respected", async () => {
    const { uploadId } = await send(as.client, juniper(), makePdf([unique()]));
    const member = `/api/workspaces/${juniper()}/members`;
    await as.ownerA.http(`${member}/${world.people.client.id}`, { method: "DELETE" });
    expect((await finalize(as.client, juniper(), uploadId)).status).toBe(404);
    // Past the route's guard, the database function checks for itself.
    expect((await admin.rpc("begin_finalize", { p_actor: world.people.client.id, p_workspace: juniper(), p_upload: uploadId })).error?.code).toBe("PD404");
    await as.ownerA.http(member, { method: "POST", body: { userId: world.people.client.id } });
    expect((await finalize(as.client, juniper(), uploadId)).status).toBe(202);
  });

  it("the scheduler's endpoint refuses everyone else", async () => {
    const now = String(Math.floor(Date.now() / 1000));
    const tries: Record<string, string>[] = [{}, { "x-worker-time": now, "x-worker-signature": "0".repeat(64) }, { authorization: "Bearer x" }];
    for (const headers of tries) {
      const response = await fetch(`${process.env.APP_URL}/api/internal/jobs/run`, { method: "POST", headers });
      expect(response.status).toBe(401);
    }
    expect((await as.ownerA.http("/api/internal/jobs/run", { method: "POST" })).status).toBe(401);
    expect((await as.ownerA.http("/api/internal/jobs/run")).status).toBe(405);
  });

  // CI gives the app a throwaway secret. A real deployment is tested through its own scheduler instead.
  it.runIf(process.env.JOB_RUNNER_SECRET)("the scheduler's endpoint accepts a fresh signature and refuses an old one", async () => {
    const call = (time: number) => fetch(`${process.env.APP_URL}/api/internal/jobs/run`, {
      method: "POST", headers: { "x-worker-time": String(time), "x-worker-signature": signRun(String(time), process.env.JOB_RUNNER_SECRET!) },
    });
    const now = Math.floor(Date.now() / 1000);
    const accepted = await call(now);
    expect([accepted.status, await accepted.json()]).toEqual([202, { accepted: true }]);
    expect((await call(now - 301)).status).toBe(401);
  });
});

describe("what gets accepted", () => {
  it("refuses bad names, types and sizes before reserving anything", async () => {
    const tries: [string, string, number, number][] = [
      ["notes.txt", "text/plain", 10, 400], ["big.pdf", "application/pdf", 10_485_761, 413], ["empty.pdf", "application/pdf", 0, 400],
      ["a\u0000.pdf", "application/pdf", 10, 400], ["invoice‮fdp.exe", "application/pdf", 10, 400], ["../../etc.pdf", "application/pdf", 10, 400], ["  ", "application/pdf", 10, 400],
    ];
    const before = await rows(`select count(*)::int as n from private.uploads where firm_id = '${world.firms.a}'`);
    for (const [name, type, size, status] of tries) expect((await init(as.accountant, juniper(), size, name, type)).status).toBe(status);
    expect(await rows(`select count(*)::int as n from private.uploads where firm_id = '${world.firms.a}'`)).toEqual(before);
  });

  it("refuses a disguised file by its bytes, with the same answer each time", async () => {
    const { uploadId } = await send(as.accountant, juniper(), Buffer.from("<html><script>alert(1)</script></html>"), "invoice.pdf");
    for (let round = 0; round < 2; round += 1) {
      const result = await finalize(as.accountant, juniper(), uploadId);
      expect(result).toMatchObject({ status: 415, data: { error: { code: "unsupported_content" } } });
    }
  });

  it("refuses to finalize what never arrived, or a path of the caller's choosing", async () => {
    const { data } = await init(as.accountant, juniper(), 10);
    expect((await finalize(as.accountant, juniper(), data.uploadId)).data.error.code).toBe("upload_missing");
    expect((await finalize(as.accountant, juniper(), randomUUID())).status).toBe(404);
    expect((await as.accountant.http(`/api/workspaces/${juniper()}/uploads/finalize`, { method: "POST", body: { uploadId: data.uploadId, path: "files/other" } })).status).toBe(400);
  });

  it("refuses an expired reservation", async () => {
    const { uploadId } = await send(as.accountant, juniper(), makePdf([unique()]));
    await sql(`update private.uploads set expires_at = now() where id = '${uploadId}'`);
    expect(await finalize(as.accountant, juniper(), uploadId)).toMatchObject({ status: 410, data: { error: { code: "upload_expired" } } });
  });
});

describe("the same file twice", () => {
  it("same bytes, same client: the existing document, whatever the name", async () => {
    const bytes = makePdf([unique()]);
    const first = await upload(as.accountant, juniper(), bytes, "one.pdf");
    const second = await upload(as.client, juniper(), bytes, "two.pdf");
    expect(second).toMatchObject({ status: 200, data: { duplicate: true, document: { id: first.data.document.id, filename: "one.pdf" } } });
    await settled(as.accountant, first.data.document.id);
    expect((await as.accountant.db.from("chunks").select("seq").eq("document_id", first.data.document.id)).data).toHaveLength(1);
  });

  it("same name, different bytes: a different document", async () => {
    const [a, b] = [await upload(as.accountant, juniper(), makePdf([unique()]), "same.pdf"), await upload(as.accountant, juniper(), makePdf([unique()]), "same.pdf")];
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(a.data.document.id).not.toBe(b.data.document.id);
  });

  it("same bytes, another client or practice: separate documents that say nothing about each other", async () => {
    const bytes = makePdf([unique()]);
    const results = [await upload(as.ownerA, juniper(), bytes), await upload(as.ownerA, world.workspaces.meridian, bytes), await upload(as.ownerB, world.workspaces.cedar, bytes)];
    expect(results.map(({ data }) => data.duplicate)).toEqual([false, false, false]);
    expect(new Set(results.map(({ data }) => data.document.id)).size).toBe(3);
  });

  it("uploaded five times at once: one document and one job", async () => {
    const bytes = makePdf([unique()]);
    const sent = [];
    for (let index = 0; index < 5; index += 1) sent.push(await send(as.ownerB, world.workspaces.cedar, bytes));
    const results = await Promise.all(sent.map(({ uploadId }) => finalize(as.ownerB, world.workspaces.cedar, uploadId)));
    expect(results.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 202]);
    const [id, ...others] = new Set(results.map(({ data }) => data.document.id));
    expect(others).toEqual([]);
    expect(await rows(`select count(*)::int as n from private.jobs where document_id = '${id}'`)).toEqual([{ n: 1 }]);
  });

  it("finalizing one upload repeatedly, even at once, always gives the same answer", async () => {
    const { uploadId } = await send(as.ownerB, world.workspaces.cedar, makePdf([unique()]));
    const results = [...await Promise.all([1, 2, 3].map(() => finalize(as.ownerB, world.workspaces.cedar, uploadId))), await finalize(as.ownerB, world.workspaces.cedar, uploadId)];
    expect(new Set(results.map(({ data }) => `${data.document.id} ${data.duplicate}`)).size).toBe(1);
  });

  it("a duplicate of a failed document says it failed", async () => {
    const bytes = damagedPdf(randomUUID());
    const first = await upload(as.accountant, juniper(), bytes);
    await settled(as.accountant, first.data.document.id);
    expect((await upload(as.client, juniper(), bytes)).data).toMatchObject({ duplicate: true, document: { status: "failed", problem: { code: "pdf_damaged" } } });
  });
});

describe("stored files", () => {
  it("cannot be changed or reached with an upload address", async () => {
    const bytes = makePdf([unique()]);
    const { uploadId, uploadUrl } = await send(as.accountant, juniper(), bytes);
    const forged = makePdf(["Forged"]);
    expect(await put(uploadUrl, forged)).toBe(false);
    expect(await put(uploadUrl, forged, "application/pdf", { "x-upsert": "true" })).toBe(false);
    const { data } = await finalize(as.accountant, juniper(), uploadId);
    await settled(as.accountant, data.document.id);

    const [row] = await rows<{ path: string; hash: string; incoming: string }>(`select d.storage_path as path, encode(d.sha256, 'hex') as hash, u.incoming_path as incoming
      from public.documents d join private.uploads u on u.document_id = d.id where u.id = '${uploadId}'`);
    expect(row!.path).not.toBe(row!.incoming);
    // The address still works for two hours, but only for a path the document does not use.
    for (const path of [row!.path, `files/${world.firms.b}/x`]) expect(await put(uploadUrl.replace(row!.incoming, path), forged)).toBe(false);
    // Cleanup has replaced the incoming object with a placeholder that blocks the address for good.
    for (let attempt = 0; attempt < 90; attempt += 1) {
      if ((await rows(`select 1 from private.storage_cleanup where path = '${row!.incoming}' and blocked_at is not null and held_bytes = 0`)).length) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    expect(await put(uploadUrl, forged)).toBe(false);
    expect((await admin.storage.from("documents").download(row!.incoming)).data?.size).toBe(1);

    const source = await as.client.http(`/api/documents/${data.document.id}/source`);
    expect(source.status).toBe(302);
    expect(source.headers.get("cache-control")).toContain("no-store");
    const original = Buffer.from(await (await fetch(source.headers.get("location")!)).arrayBuffer());
    expect(createHash("sha256").update(original).digest("hex")).toBe(row!.hash);
    expect(original.equals(bytes)).toBe(true);
    for (const db of [as.accountant.db, as.ownerB.db, anonymous()]) expect((await db.storage.from("documents").download(row!.path)).error).toBeTruthy();
  });

  it("links to originals stop working within a minute", async () => {
    const { data } = await upload(as.accountant, juniper(), makePdf([unique()]));
    const location = (await as.accountant.http(`/api/documents/${data.document.id}/source`)).headers.get("location")!;
    const { exp, iat } = JSON.parse(Buffer.from(new URL(location).searchParams.get("token")!.split(".")[1]!, "base64url").toString());
    expect(exp - iat).toBe(60);
  });
});

describe("limits", () => {
  const capped = (name: string, value: string | number) => sql(`insert into private.firm_limits (firm_id, name, value) values ('${world.firms.b}', '${name}', ${value})
    on conflict (firm_id, name) do update set value = excluded.value`);
  const extraFiles = () => rows(`select name from storage.objects o where o.bucket_id = 'documents' and o.name like 'files/${world.firms.b}/%'
    and not exists (select 1 from public.documents d where d.storage_path = o.name)`);
  afterAll(() => sql(`delete from private.firm_limits where firm_id = '${world.firms.b}'`));

  it("calling finalize again and again stores one copy", async () => {
    const before = (await extraFiles()).length;
    const { uploadId } = await send(as.ownerB, world.workspaces.cedar, makePdf([unique()]));
    const results = await Promise.all(Array.from({ length: 8 }, () => finalize(as.ownerB, world.workspaces.cedar, uploadId)));
    expect(new Set(results.map(({ data }) => data.document.id)).size).toBe(1);
    expect(await extraFiles()).toHaveLength(before);
    expect(await rows(`select count(*)::int as n from private.storage_cleanup c, private.uploads u where u.id = '${uploadId}' and c.path = u.staged_path`)).toEqual([{ n: 0 }]);
  });

  it("a full client refuses before storing anything, even a PDF declared as a picture", async () => {
    const before = (await extraFiles()).length;
    const { uploadId } = await send(as.ownerB, world.workspaces.cedar, makePdf([unique()]), "picture.png", "image/png");
    await capped("pdfs_per_workspace", `(select count(*) from public.documents where workspace_id = '${world.workspaces.cedar}' and media_type = 'application/pdf')`);
    for (let round = 0; round < 3; round += 1) {
      expect(await finalize(as.ownerB, world.workspaces.cedar, uploadId)).toMatchObject({ status: 409, data: { error: { code: "limit_documents" } } });
    }
    expect((await init(as.ownerB, world.workspaces.cedar, 10)).data.error.code).toBe("limit_documents");
    expect(await extraFiles()).toHaveLength(before);
  });

  it("the document limit holds when uploads finish at the same moment", async () => {
    const count = `(select count(*) from public.documents where workspace_id = '${world.workspaces.cedar}' and media_type = 'application/pdf')`;
    await capped("pdfs_per_workspace", 1000);
    const sent = [];
    for (let index = 0; index < 3; index += 1) sent.push(await send(as.ownerB, world.workspaces.cedar, makePdf([unique()])));
    await capped("pdfs_per_workspace", `${count} + 1`);
    const results = await Promise.all(sent.map(({ uploadId }) => finalize(as.ownerB, world.workspaces.cedar, uploadId)));
    expect(results.map(({ status }) => status).sort()).toEqual([202, 409, 409]);
    await Promise.all(sent.map(({ uploadId }) => cancel(as.ownerB, world.workspaces.cedar, uploadId)));
  });

  it("cancelling gives the room back, and cannot undo a finished upload", async () => {
    await capped("pdfs_per_workspace", 1000);
    const { data } = await init(as.ownerB, world.workspaces.cedar, 10);
    expect((await cancel(as.ownerA, world.workspaces.juniper, data.uploadId)).status).toBe(404);
    expect((await cancel(as.ownerB, world.workspaces.cedar, data.uploadId)).status).toBe(200);
    expect((await finalize(as.ownerB, world.workspaces.cedar, data.uploadId)).data.error.code).toBe("upload_cancelled");
    const done = await send(as.ownerB, world.workspaces.cedar, makePdf([unique()]));
    const { document } = (await finalize(as.ownerB, world.workspaces.cedar, done.uploadId)).data;
    await cancel(as.ownerB, world.workspaces.cedar, done.uploadId);
    expect((await finalize(as.ownerB, world.workspaces.cedar, done.uploadId)).data.document.id).toBe(document.id);
  });

  it("hold when many people reserve at once: five unfinished each, and the practice's storage for all", async () => {
    // A reservation holds the 10 MB its address allows, so ten fit in 100 MB whoever makes them.
    const people = [as.ownerA, as.adminA, as.accountant, as.client];
    const results = await Promise.all(people.map((who) => Promise.all(Array.from({ length: 7 }, () => init(who, juniper(), 10)))));
    for (const mine of results) expect(mine.filter(({ status }) => status === 201).length).toBeLessThanOrEqual(5);
    const all = results.flat();
    const refused = all.filter(({ status }) => status !== 201);
    expect(all.length - refused.length).toBeLessThanOrEqual(10);
    for (const { data } of refused) expect(["limit_firm_storage", "limit_active_uploads"]).toContain(data.error.code);
    expect(refused.some(({ data }) => data.error.code === "limit_firm_storage")).toBe(true);
    const [used] = await rows<{ bytes: number }>(`select (coalesce((select sum(size_bytes) from public.documents where firm_id = '${world.firms.a}'), 0)
      + coalesce((select sum(held_bytes) from private.storage_cleanup where firm_id = '${world.firms.a}'), 0))::int as bytes`);
    expect(used!.bytes).toBeLessThanOrEqual(104_857_600);
  });
});
