// Uploads every fixture to a running Practice Desk (APP_URL), exactly as a person would, and scores what it
// publishes. Scans make real model calls. It works in throwaway practices and deletes them afterwards.
//   APP_URL=https://… FIXTURES_DIR=… npm run eval:live
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { detectMediaType } from "@/lib/uploads/file-type";
import { cleanUp, createTestWorld, rows, signIn, type Session } from "../tests/integration/support";
import { EXPECTED } from "./expected";
import { report, score, type Score } from "./score";

const DIR = process.env.FIXTURES_DIR ?? "";
const WAIT_MS = 20 * 60_000;

afterAll(async () => { if (process.env.APP_URL && existsSync(DIR)) await cleanUp(); }, 120_000);

it.runIf(Boolean(process.env.APP_URL) && existsSync(DIR))("every fixture, on a running deployment", async () => {
  const world = await createTestWorld();
  const [a, b] = [await signIn(world.people.ownerA), await signIn(world.people.ownerB)];
  // One client per folder, as the fixtures' own notes ask. Cedar belongs to the second practice.
  const target: Record<string, [Session, string]> = {
    "01_Juniper_Transit": [a, world.workspaces.juniper], "02_Meridian_Venue_Works": [a, world.workspaces.meridian],
    "03_Cedar_Fulfilment": [b, world.workspaces.cedar], "04_OCR_And_Recovery": [a, world.workspaces.intake],
  };
  const files = (readdirSync(DIR, { recursive: true }) as string[]).filter((file) => path.basename(file) in EXPECTED);
  expect(files).toHaveLength(Object.keys(EXPECTED).length);

  const uploaded: { name: string; who: Session; workspace: string; id: string; sent: number }[] = [];
  for (const file of files) {
    const name = path.basename(file), bytes = readFileSync(path.join(DIR, file));
    const [who, workspace] = target[EXPECTED[name]!.folder]!;
    const mediaType = detectMediaType(bytes)!;
    const reserved = await who.http(`/api/workspaces/${workspace}/uploads/init`, { method: "POST", body: { filename: name, mediaType, size: bytes.length } });
    expect(reserved.status, name).toBe(201);
    expect((await fetch(reserved.data.uploadUrl, { method: "PUT", headers: { "Content-Type": mediaType }, body: new Uint8Array(bytes) })).ok, name).toBe(true);
    const sent = Date.now();
    const done = await who.http(`/api/workspaces/${workspace}/uploads/finalize`, { method: "POST", body: { uploadId: reserved.data.uploadId } });
    expect(done.status, name).toBe(202);
    uploaded.push({ name, who, workspace, id: done.data.document.id, sent });
  }

  const scores: Score[] = [];
  const checks: string[] = [];
  for (const { name, who, workspace, id, sent } of uploaded) {
    let document: { status: string; problem: { code: string } | null; readyAt: string | null; createdAt: string; pageCount: number | null } | null = null;
    for (const start = Date.now(); Date.now() - start < WAIT_MS; await new Promise((resolve) => setTimeout(resolve, 3000))) {
      document = (await who.http(`/api/documents/${id}`)).data.document;
      if (document!.status === "ready" || document!.status === "failed") break;
    }
    const [{ calls }] = await rows<{ calls: number }>(`select count(*)::int as calls from private.model_calls where document_id = '${id}'`) as [{ calls: number }];
    const ms = (document?.readyAt ? Date.parse(document.readyAt) : Date.now()) - sent;
    if (document?.status !== "ready") {
      scores.push(score(name, EXPECTED[name]!, { outcome: document?.problem?.code ?? document?.status ?? "missing", extraction: null, pages: [], calls, ms }));
      continue;
    }
    const exported = JSON.parse((await who.http(`/api/documents/${id}/export`)).text);
    scores.push(score(name, EXPECTED[name]!, { outcome: "ready", extraction: exported.extraction, pages: exported.pages, calls, ms }));
    // The inspector and a drawn page, which need the native canvas library on the server.
    const image = await who.http(`/api/documents/${id}/pages/1/image`);
    const page = await who.http(`/w/${workspace}/documents/${id}`);
    checks.push(`${name}: page image ${image.status} ${image.headers.get("content-type")} ${image.text.length} bytes; inspector ${page.status === 200 ? "200" : page.status}`);
  }
  mkdirSync("evaluation/results", { recursive: true });
  writeFileSync("evaluation/results/live.md", report(`Fixture evaluation: live on ${new URL(process.env.APP_URL!).host}`, scores,
    `Uploaded through the app's own API on ${new Date().toISOString()}, processed by its own worker, and read back from the JSON export. Scans made real model calls; "Calls" counts every call recorded for the file, including failed or repeated ones. "Seconds" runs from upload to Ready, so it includes waiting in the queue.`)
    + `\n## Page images\n\n${checks.map((line) => `* ${line}`).join("\n")}\n`);
  expect(scores.filter((s) => s.outcome).length).toBe(files.length);
});
