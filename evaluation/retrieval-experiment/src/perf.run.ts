// Latency, throughput, memory and storage on this machine (Windows 11, 8 GB RAM, CPU only, loopback PostgreSQL 17).
// Measured numbers are local; network latency to hosted Supabase and serverless cold starts are NOT included and are
// handled only as labelled estimates in the report.
import { readdirSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { assembleEvidence } from "@/lib/retrieval/assemble";
import type { Candidate } from "@/lib/retrieval/evidence";
import { connect, type Db } from "./db";
import { Embedder } from "./embed-client";
import { RESULTS } from "./paths";
import { loadStore, questions, readJson, scopeOf } from "./runner";
import { bm25, dense, hybrid, scopedUnits, snapshot, type HybridConfig, type VectorStore } from "./strategies";

const REPS = 3;
// Size of the model weights in the local Hugging Face cache (the blobs folder is empty on this Windows cache).
function weightBytes(hubId: string) {
  const snaps = path.join(os.homedir(), ".cache/huggingface/hub", `models--${hubId.replace("/", "--")}`, "snapshots");
  try {
    return readdirSync(snaps).flatMap((rev) => readdirSync(path.join(snaps, rev)).filter((f) => /\.(safetensors|bin)$/.test(f))
      .map((f) => statSync(path.join(snaps, rev, f)).size)).reduce((a, b) => Math.max(a, b), 0);
  } catch { return null; }
}
const now = () => performance.now();
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]!; };
const stats = (xs: number[]) => ({ n: xs.length, mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2),
  p50: +pct(xs, 0.5).toFixed(2), p95: +pct(xs, 0.95).toFixed(2), max: +Math.max(...xs).toFixed(2) });

type Q = ReturnType<typeof questions>[number];
type Timings = Record<string, number>;

async function runOne(db: Db, q: Q, strategy: "bm25" | "dense" | "hybrid", embedder: Embedder, store: VectorStore, cfg: HybridConfig) {
  const t: Timings = {};
  const scope = scopeOf(q);
  const start = now();
  let s = now();
  const snap = await snapshot(db, scope, q.question); t.snapshot = now() - s;
  let lexical: Candidate[] = [];
  if (strategy !== "dense") { s = now(); lexical = await bm25(db, scope, q.question, snap); t.bm25Rpc = now() - s; }
  let list: Candidate[] = lexical;
  if (strategy !== "bm25") {
    s = now(); const units = await scopedUnits(db, scope); t.unitsFetch = now() - s;
    s = now(); const { vector, modelMs } = await embedder.embed(q.question); t.queryEmbedRoundTrip = now() - s; t.queryEmbedModel = modelMs;
    s = now(); const ranked = dense(units, vector, store, strategy === "hybrid" ? cfg.denseDepth : 32); t.denseRank = now() - s;
    if (strategy === "hybrid") { s = now(); list = hybrid(lexical, ranked, q.question, cfg); t.fusion = now() - s; } else list = ranked.slice(0, 32);
  }
  s = now(); assembleEvidence(list, q.question); t.assembly = now() - s;
  t.endToEnd = now() - start;
  return t;
}

it("measures latency, throughput, memory and storage", async () => {
  const tuning = readJson<{ chosenDense: { store: string; model: string }; chosenHybrid: HybridConfig }>(path.join(RESULTS, "tuning.json"));
  const cfg = tuning.chosenHybrid;
  const qs = questions("held-out.json");
  const db = await connect();
  const result: Record<string, unknown> = {
    environment: { platform: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length,
      totalMemoryBytes: os.totalmem(), node: process.version, database: "PostgreSQL 17 on loopback (127.0.0.1:54399)", reps: REPS,
      queries: qs.length, note: "Local CPU measurements. No network hop to Supabase, no serverless cold start, no GPU." },
  };
  const embedders: Embedder[] = [];
  try {
    // Cold start of each candidate embedding runtime (process spawn + library import + model load from local cache).
    const cold: Record<string, unknown> = {};
    for (const model of ["bge-small", "bge-base"]) {
      const e = new Embedder(model);
      const ready = await e.ready;
      const first = now(); const { modelMs } = await e.embed("What is the claim deadline for a delayed temperature-controlled shipment?");
      const firstRoundTrip = now() - first;
      const warm: number[] = [];
      for (const q of qs.slice(0, 20)) warm.push((await e.embed(q.question)).modelMs);
      cold[model] = { spawnToReadyMs: +ready.spawnToReadyMs.toFixed(1), modelLoadMs: ready.initMs, rssAfterLoadBytes: ready.rss,
        firstQueryModelMs: modelMs, firstQueryRoundTripMs: +firstRoundTrip.toFixed(1), warmQueryModelMs: stats(warm), peakRssBytes: (await e.stats()).peakRss };
      e.close();
    }
    result.coldStart = cold;

    const embedder = new Embedder(tuning.chosenDense.model); embedders.push(embedder);
    await embedder.ready;
    const stores: Record<string, VectorStore> = { [tuning.chosenDense.store]: loadStore(tuning.chosenDense.store) };
    const store = stores[tuning.chosenDense.store]!;
    // Warm-up pass, not recorded.
    for (const q of qs.slice(0, 5)) for (const st of ["bm25", "dense", "hybrid"] as const) await runOne(db, q, st, embedder, store, cfg);

    const warm: Record<string, Record<string, unknown>> = {};
    for (const st of ["bm25", "dense", "hybrid"] as const) {
      const all: Timings[] = [];
      for (let r = 0; r < REPS; r++) for (const q of qs) all.push(await runOne(db, q, st, embedder, store, cfg));
      const keys = [...new Set(all.flatMap((t) => Object.keys(t)))];
      warm[st] = Object.fromEntries(keys.map((k) => [k, stats(all.map((t) => t[k]!).filter((v) => v !== undefined))]));
    }
    result.warmLatencyMs = warm;

    // Throughput: N concurrent workers, each with its own database connection; one shared embedding process
    // (a single model instance, as a single server would have).
    const throughput: Record<string, unknown> = {};
    for (const st of ["bm25", "hybrid"] as const) {
      for (const c of [1, 2, 4]) {
        const clients = await Promise.all(Array.from({ length: c }, () => connect()));
        const queue = [...qs, ...qs];
        const lat: number[] = [];
        const start = now();
        await Promise.all(clients.map(async (client) => {
          for (let q = queue.shift(); q; q = queue.shift()) lat.push((await runOne(client, q, st, embedder, store, cfg)).endToEnd);
        }));
        const seconds = (now() - start) / 1000;
        throughput[`${st}@${c}`] = { queries: lat.length, seconds: +seconds.toFixed(2), queriesPerSecond: +(lat.length / seconds).toFixed(2), latencyMs: stats(lat) };
        await Promise.all(clients.map((x) => x.end()));
      }
    }
    result.throughput = throughput;

    const nodeMem = process.memoryUsage();
    result.memory = { embedder: await embedder.stats(), nodeRssBytes: nodeMem.rss, nodeHeapUsedBytes: nodeMem.heapUsed,
      vectorStoreInMemoryBytes: store.data.byteLength,
      note: "Python embedding process peak RSS is the dominant cost; Node RSS includes vitest and the loaded store." };

    // Storage.
    const metas = ["bge-small.mirror", "e5-small.mirror", "bge-base.mirror"].map((k) => readJson<Record<string, unknown>>(path.join(RESULTS, "..", ".work", "vectors", `${k}.meta.json`)));
    const rel = (await db.query(`select c.relname, pg_total_relation_size(c.oid)::bigint as total, pg_relation_size(c.oid)::bigint as heap
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname in ('chunks','facts','document_pages','documents','chunks_search_idx')`)).rows;
    const counts = (await db.query(`select (select count(*) from public.chunks)::int chunks, (select count(*) from public.facts)::int facts`)).rows[0];
    result.storage = {
      vectors: metas.map((m) => ({ model: m.model, dimensions: m.dimensions, vectors: m.vectors, float32Bytes: (m.vectors as number) * (m.dimensions as number) * 4,
        bytesPerVector: (m.dimensions as number) * 4, modelWeightBytes: weightBytes(m.hubId as string) })),
      postgres: Object.fromEntries(rel.map((r) => [r.relname, { totalBytes: Number(r.total), heapBytes: Number(r.heap) }])),
      rowCounts: counts,
      note: "Database counts include probe workspaces (quarry, other firm) and shadow rows. Vector stores cover all 1,463 units, probes included.",
    };
    writeFileSync(path.join(RESULTS, "performance.json"), JSON.stringify(result, null, 1));
    console.info(JSON.stringify(result, null, 1));
    expect(Object.keys(warm)).toHaveLength(3);
  } finally {
    embedders.forEach((e) => e.close());
    await db.end();
  }
});
