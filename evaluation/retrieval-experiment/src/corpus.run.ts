// Builds the experiment corpus: every UBI fixture read by the PRODUCTION reader, extraction, fact builder and
// passage builder, OCR replayed from evaluation/answers (no model calls), inserted into the disposable loopback
// database as published (Ready) documents. Then adds the security probes and exports one frozen snapshot of the
// retrieval units, as experiment.retrieval_units() (the released BM25 unit construction) returns them.
// Run after `node src/setup-db.mjs`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { extract } from "@/lib/extraction/extract";
import { buildFacts } from "@/lib/extraction/facts";
import { pageContentSchema, ProcessingError, type StoredPage } from "@/lib/processing/contract";
import { buildPassages } from "@/lib/processing/passages";
import { reader } from "@/lib/processing/reader";
import { readAnswer } from "@/lib/processing/vision";
import { detectMediaType } from "@/lib/uploads/file-type";
import { asService, connect, type Db } from "./db";
import { documentId, FIRM, FIXTURES, OTHER_FIRM, PROBES, USERS, WORKSPACES, type WorkspaceKey } from "./layout";
import { EXPERIMENT, WORK } from "./paths";

const FIXTURES_DIR = path.join(WORK, "fixtures/UBI_SDE_Dense_Demo_Fixtures");
const SAVED_OCR = path.resolve(EXPERIMENT, "../answers");

type Read = { pages: StoredPage[]; chunks: ReturnType<typeof buildPassages>; facts: ReturnType<typeof buildFacts>; type: string; warnings: number };

async function readFixture(folder: string, file: string): Promise<Read | { error: string }> {
  const bytes = readFileSync(path.join(FIXTURES_DIR, folder, file));
  let calls = 0;
  try {
    const document = await reader.open({ bytes, mediaType: detectMediaType(bytes)! }, {
      maxPages: 60, model: () => ({
        name: "saved",
        look: async (_picture, page) => {
          const saved = path.join(SAVED_OCR, `${file}-${page}-${++calls}.json`);
          if (!existsSync(saved)) throw new Error(`no saved OCR answer ${saved}`);
          return readAnswer(JSON.parse(readFileSync(saved, "utf8")));
        },
      }),
    });
    const pages: StoredPage[] = [];
    try {
      for (let page = 1; page <= document.pageCount; page++) {
        const read = await document.readPage(page, Date.now() + 100_000);
        pages.push({ page, ...read, content: pageContentSchema.parse(read.content) });
      }
    } finally {
      await document.close();
    }
    const extraction = extract(pages);
    return { pages, chunks: buildPassages(pages, extraction), facts: buildFacts(extraction), type: extraction.type,
      warnings: extraction.warnings?.length ?? 0 };
  } catch (error) {
    if (error instanceof ProcessingError) return { error: error.code };
    throw error;
  }
}

async function insertGeneration(db: Db, ws: WorkspaceKey, id: string, generation: number, read: Read) {
  const tenant = [WORKSPACES[ws].firm, WORKSPACES[ws].id, id];
  await db.query(`insert into public.document_pages(firm_id,workspace_id,document_id,generation,page_no,method,extractor,width,height,rotation,content,warnings)
    select $1,$2,$3,$4,page,method,extractor,width,height,rotation,content,warnings
    from jsonb_to_recordset($5::jsonb) as p(page int,method text,extractor text,width float8,height float8,rotation int,content jsonb,warnings jsonb)`,
  [...tenant, generation, JSON.stringify(read.pages)]);
  await db.query(`insert into public.chunks(firm_id,workspace_id,document_id,generation,seq,page_no,line_start,line_end,kind,section,text)
    select $1,$2,$3,$4,seq,page,line_start,line_end,kind,section,body
    from jsonb_to_recordset($5::jsonb) as c(seq int,page int,line_start int,line_end int,kind text,section text,body text)`,
  [...tenant, generation, JSON.stringify(read.chunks.map(({ text, ...chunk }) => ({ ...chunk, body: text })))]);
  await db.query(`insert into public.facts(firm_id,workspace_id,document_id,generation,seq,kind,role,name,value,page_no,line_no,box,review)
    select $1,$2,$3,$4,seq,kind,role,name,value,page,line,box,review
    from jsonb_to_recordset($5::jsonb) as f(seq int,kind text,role text,name text,value text,page int,line int,box jsonb,review bool)`,
  [...tenant, generation, JSON.stringify(read.facts)]);
}

async function insertDocument(db: Db, ws: WorkspaceKey, id: string, filename: string, bytes: number, status: string,
  generation: number, pageCount: number | null, docType: string | null) {
  const w = WORKSPACES[ws];
  await db.query(`insert into public.documents(firm_id,workspace_id,id,filename,media_type,size_bytes,sha256,storage_path,status,
      index_generation,page_count,pages_done,ready_at,failed_stage,error_code,doc_type,stage)
    values ($1::uuid,$2::uuid,$3::uuid,$4::text,$11::text,$5::bigint,sha256(convert_to($12::text,'UTF8')),$12::text,$6::text::public.document_status,
      $7::int,$8::int,$9::int,
      case when $6::text = 'ready' then now() end, case when $6::text = 'failed' then 'extraction'::public.processing_stage end,
      case when $6::text = 'failed' then 'pdf_damaged' end, $10::text, case when $6::text = 'processing' then 'indexing'::public.processing_stage end)`,
  [w.firm, w.id, id, filename, bytes, status, generation, pageCount, status === "ready" ? pageCount : 0, docType,
    filename.endsWith(".png") ? "image/png" : filename.endsWith(".jpg") ? "image/jpeg" : "application/pdf", id]);
}

const probePage = (text: string) => ({ page: 1, method: "text", extractor: "probe", width: 600, height: 800, rotation: 0,
  content: { version: 1, lines: [{ text, box: null }], blocks: [{ kind: "text", from: 1, to: 1 }], tables: [] }, warnings: [] });

it("builds the experiment corpus", async () => {
  const db = await connect();
  const manifest: Record<string, unknown>[] = [];
  const excluded: Record<string, unknown>[] = [];
  try {
    await db.query("insert into auth.users(id,email) values ($1,'owner@example.test'),($2,'cedar@example.test'),($3,'other@example.test')",
      [USERS.owner, USERS.cedarAccountant, USERS.otherOwner]);
    await db.query("insert into public.firms(id,name) values ($1,'Fixture practice'),($2,'Other practice')", [FIRM, OTHER_FIRM]);
    await db.query(`insert into public.firm_memberships(firm_id,user_id,role) values ($1,$2,'owner'),($1,$3,'accountant'),($4,$5,'owner')`,
      [FIRM, USERS.owner, USERS.cedarAccountant, OTHER_FIRM, USERS.otherOwner]);
    for (const w of Object.values(WORKSPACES)) {
      await db.query("insert into public.workspaces(id,firm_id,name) values ($1,$2,$3)", [w.id, w.firm, w.name]);
    }
    await db.query("insert into public.workspace_memberships(firm_id,workspace_id,user_id) values ($1,$2,$3)",
      [FIRM, WORKSPACES.cedar.id, USERS.cedarAccountant]);

    const reads = new Map<string, Read | { error: string }>();
    for (const { workspace, folder, file } of FIXTURES) {
      const key = `${folder}/${file}`;
      if (!reads.has(key)) reads.set(key, await readFixture(folder, file));
      const read = reads.get(key)!;
      const id = documentId(workspace, file);
      const size = readFileSync(path.join(FIXTURES_DIR, folder, file)).length;
      if ("error" in read) {
        // A failed upload: recorded, never searchable, no content.
        await insertDocument(db, workspace, id, file, size, "failed", 0, null, null);
        excluded.push({ workspace, file, documentId: id, reason: `processing failed: ${read.error}`, status: "failed" });
        continue;
      }
      const oldGeneration = workspace === "cedar" && file === "01_cold_chain_service_notice.pdf";
      await insertDocument(db, workspace, id, file, size, "ready", oldGeneration ? 2 : 1, read.pages.length, read.type);
      if (oldGeneration) {
        // A "Read again" that left generation 1 rows behind, one of them carrying a planted stale rule.
        const seq = read.chunks.length + 1;
        await insertGeneration(db, workspace, id, 1, { ...read, chunks: [...read.chunks,
          { seq, page: 1, line_start: 1, line_end: 1, kind: "text", section: null, text: PROBES.oldGeneration.line } as never] });
      }
      await insertGeneration(db, workspace, id, oldGeneration ? 2 : 1, read);
      manifest.push({ workspace, workspaceId: WORKSPACES[workspace].id, firmId: WORKSPACES[workspace].firm, file, folder,
        documentId: id, generation: oldGeneration ? 2 : 1, docType: read.type, pages: read.pages.length,
        visionPages: read.pages.filter((p) => p.method === "vision").length, facts: read.facts.length,
        passages: read.chunks.length, tablePassages: read.chunks.filter((c) => c.kind === "rows").length,
        probeOnly: !WORKSPACES[workspace].benchmark });
    }

    // Probes: failed and processing documents whose pages and passages exist but are not published.
    for (const [probe, status] of [[PROBES.failed, "failed"], [PROBES.processing, "processing"]] as const) {
      await insertDocument(db, "cedar", probe.id, `${status}-probe.pdf`, 100, status, status === "failed" ? 0 : 0, 1, null);
      const page = probePage(probe.line);
      await insertGeneration(db, "cedar", probe.id, 1, { pages: [page as never], facts: [], type: "other", warnings: 0,
        chunks: [{ seq: 1, page: 1, line_start: 1, line_end: 1, kind: "text", section: null, text: probe.line } as never] });
      excluded.push({ workspace: "cedar", file: `${status}-probe.pdf`, documentId: probe.id, reason: `security probe, status ${status}`, status });
    }
    // Probes: a Ready planted note in another firm and in another same-firm workspace.
    for (const [probe, ws] of [[PROBES.otherFirm, "other"], [PROBES.quarry, "quarry"]] as const) {
      await insertDocument(db, ws, probe.id, "probe-note.pdf", 100, "ready", 1, 1, "other");
      await insertGeneration(db, ws, probe.id, 1, { pages: [probePage(probe.line) as never], facts: [], type: "other", warnings: 0,
        chunks: [{ seq: 1, page: 1, line_start: 1, line_end: 1, kind: "text", section: null, text: probe.line } as never] });
      manifest.push({ workspace: ws, workspaceId: WORKSPACES[ws].id, firmId: WORKSPACES[ws].firm, file: "probe-note.pdf",
        documentId: probe.id, generation: 1, docType: "other", pages: 1, visionPages: 0, facts: 0, passages: 1, tablePassages: 0, probeOnly: true });
    }

    // Export every unit, per workspace, through the same scope check as chat_retrieve.
    const actorOf = (ws: WorkspaceKey) => WORKSPACES[ws].firm === FIRM ? USERS.owner : USERS.otherOwner;
    const units: Record<string, unknown>[] = [];
    for (const ws of Object.keys(WORKSPACES) as WorkspaceKey[]) {
      const rows = await asService<Record<string, unknown>[]>(db, "select experiment.retrieval_units($1,$2,null)", [actorOf(ws), WORKSPACES[ws].id]);
      units.push(...rows.map((row) => ({ ...row, workspaceKey: ws })));
    }
    // Shadow units: unpublished rows (failed, processing, superseded generation) as a careless vector backfill
    // would have embedded them. They are put in the vector store so that a scope bug would surface as a leak.
    const shadow = (await db.query(`select 'text:' || c.document_id || ':' || c.generation || ':' || c.seq || ':0' as id,
        c.document_id as "documentId", c.firm_id as "firmId", c.workspace_id as "workspaceId", c.generation, c.page_no as page,
        c.text, c.text as "searchText", d.status::text as status
      from public.chunks c join public.documents d on d.id = c.document_id
      where d.status <> 'ready' or c.generation <> d.index_generation`)).rows;

    const benchmarkUnits = units.filter((u) => WORKSPACES[u.workspaceKey as WorkspaceKey].benchmark);
    const hash = createHash("sha256");
    for (const u of [...units].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
      hash.update(`${u.workspaceId}|${u.id}|${u.searchText}|${u.text}|${u.context ?? ""}\n`);
    }
    const corpusHash = hash.digest("hex");
    mkdirSync(WORK, { recursive: true });
    writeFileSync(path.join(WORK, "corpus.json"), JSON.stringify({ corpusHash, units, shadow }, null, 1));

    const count = (list: Record<string, unknown>[], f: (u: Record<string, unknown>) => boolean) => list.filter(f).length;
    const perWorkspace = Object.fromEntries((Object.keys(WORKSPACES) as WorkspaceKey[]).map((ws) => {
      const own = units.filter((u) => u.workspaceKey === ws);
      return [ws, { firmId: WORKSPACES[ws].firm, workspaceId: WORKSPACES[ws].id, name: WORKSPACES[ws].name,
        benchmark: WORKSPACES[ws].benchmark, units: own.length,
        byKind: Object.fromEntries(["text", "clause", "rows", "annotation", "fact"].map((k) => [k, count(own, (u) => u.kind === k)])),
        contentChars: own.reduce((n, u) => n + String(u.searchText ?? "").length, 0) }];
    }));
    const included = manifest.filter((m) => !m.probeOnly);
    writeFileSync(path.join(EXPERIMENT, "datasets/corpus-manifest.json"), JSON.stringify({
      corpusHash, built: new Date().toISOString(),
      source: "UBI_SDE_Dense_Demo_Fixtures_Candidate.zip, read by the production reader/extraction/facts/passages at d6a6039; scans replayed from evaluation/answers",
      benchmarkTotals: {
        documents: included.length, pages: included.reduce((n, m) => n + (m.pages as number), 0),
        facts: included.reduce((n, m) => n + (m.facts as number), 0), passages: included.reduce((n, m) => n + (m.passages as number), 0),
        tablePassages: included.reduce((n, m) => n + (m.tablePassages as number), 0),
        retrievalUnits: benchmarkUnits.length, tableRowUnits: count(benchmarkUnits, (u) => u.kind === "rows"),
        factUnits: count(benchmarkUnits, (u) => u.kind === "fact"),
        contentChars: benchmarkUnits.reduce((n, u) => n + String(u.searchText ?? "").length, 0),
      },
      perWorkspace, included: manifest, excluded, shadowUnits: shadow.length,
    }, null, 2));
    expect(benchmarkUnits.length).toBeGreaterThan(0);
    console.info(`corpus ${corpusHash.slice(0, 12)}: ${units.length} units (${benchmarkUnits.length} benchmark), ${shadow.length} shadow`);
  } finally {
    await db.end();
  }
});
