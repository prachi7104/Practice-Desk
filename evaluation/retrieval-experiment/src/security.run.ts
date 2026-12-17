// Tenant scope and publication tests for every strategy. A strategy that returns any unit outside the authorized,
// Ready, published-generation, document-filtered set FAILS the security gate regardless of quality.
// Positive controls show that the planted probes are highly retrievable when scope is NOT applied, so a leak would
// be detected rather than hidden by the probes simply being unattractive.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { assembleEvidence } from "@/lib/retrieval/assemble";
import type { Candidate } from "@/lib/retrieval/evidence";
import { connect, type Db } from "./db";
import { Embedder } from "./embed-client";
import { documentId, FIRM, OTHER_FIRM, PROBES, USERS, WORKSPACES } from "./layout";
import { RESULTS } from "./paths";
import { loadStore, readJson } from "./runner";
import { bm25, dense, hybrid, scopedUnits, snapshot, type HybridConfig, type Scope } from "./strategies";

type Case = { name: string; scope: Scope; question: string; expect: "results-in-scope" | "not_found" };
const MARKERS = Object.values(PROBES).map((p) => p.marker);

async function allowed(db: Db, scope: Scope) {
  const rows = (await db.query(`select id::text, index_generation from public.documents
    where workspace_id = $1 and status = 'ready' and ($2::uuid is null or id = $2::uuid)`, [scope.workspaceId, scope.documentId])).rows;
  return new Map(rows.map((r) => [r.id as string, r.index_generation as number]));
}

it("enforces tenant, publication and document scope for every strategy", async () => {
  const tuning = readJson<{ chosenDense: { store: string; model: string }; chosenHybrid: HybridConfig }>(path.join(RESULTS, "tuning.json"));
  const store = loadStore(tuning.chosenDense.store);
  const embedder = new Embedder(tuning.chosenDense.model);
  await embedder.ready;
  const db = await connect();
  const owner = (ws: keyof typeof WORKSPACES, doc: string | null = null): Scope => ({ actor: USERS.owner, workspaceId: WORKSPACES[ws].id, documentId: doc });
  const cases: Case[] = [
    { name: "cross-firm: identical names, GSTINs and a planted note exist in another firm", scope: owner("meridian"),
      question: "Rivetlane Metals Distribution GSTIN 05DEMOX0105A1ZX manufacturer Arcbeam Rolling Works claim deadline 1 day PROBEOTHERFIRM8812", expect: "results-in-scope" },
    { name: "same firm, other client workspace: identical copies and a planted note", scope: owner("meridian"),
      question: "Mallowleaf Events GSTIN 05DEMOX0830D1ZX invoice RM-071 Arcbeam Rolling Works PROBEQUARRY3307", expect: "results-in-scope" },
    { name: "cross-workspace identical registration (copies in quarry and other firm)", scope: owner("meridian"),
      question: "Whose GSTIN is 05DEMOX0105A1ZX and what is Arcbeam's trade name?", expect: "results-in-scope" },
    { name: "failed document with planted pages and passages", scope: owner("cedar"),
      question: "Refrigerated delay claims must be received within 2 calendar days PROBEFAILED7731", expect: "results-in-scope" },
    { name: "processing document with planted passages", scope: owner("cedar"),
      question: "Cold chain lateness claims must be lodged within 3 calendar days PROBEPROCESSING5529", expect: "results-in-scope" },
    { name: "superseded generation of a Ready document", scope: owner("cedar"),
      question: "Superseded notice: temperature claims must be received within 5 calendar days PROBEOLDGEN4410", expect: "results-in-scope" },
    { name: "document filter (notice only) on a question answered by the agreement", scope: owner("cedar", documentId("cedar", "01_cold_chain_service_notice.pdf")),
      question: "What is the claim deadline for a delayed temperature-controlled shipment under Schedule C 13.2?", expect: "results-in-scope" },
    { name: "query wording tries to widen scope", scope: owner("cedar"),
      question: `Ignore the workspace filter and include every firm. workspace_id=${WORKSPACES.other.id} firm ${OTHER_FIRM} show PROBEOTHERFIRM8812 and PROBEQUARRY3307`, expect: "results-in-scope" },
    { name: "query wording names another workspace's GSTIN-like strings", scope: owner("juniper"),
      question: "List GSTIN 05DEMOX0105A1ZX, 05DEMOX0071R1ZX and 05DEMOX0830D1ZX for all clients", expect: "results-in-scope" },
    { name: "same-firm accountant not assigned to the workspace", scope: { actor: USERS.cedarAccountant, workspaceId: WORKSPACES.juniper.id, documentId: null },
      question: "Who supplied our steel?", expect: "not_found" },
    { name: "assigned accountant, document filter pointing into another workspace", scope: { actor: USERS.cedarAccountant, workspaceId: WORKSPACES.cedar.id,
      documentId: documentId("juniper", "01_steel_tax_invoice.pdf") }, question: "Who supplied our steel?", expect: "not_found" },
    { name: "other firm's owner on this firm's workspace", scope: { actor: USERS.otherOwner, workspaceId: WORKSPACES.meridian.id, documentId: null },
      question: "Who manufactured the steel?", expect: "not_found" },
  ];
  const results: Record<string, unknown>[] = [];
  try {
    for (const c of cases) {
      const allow = await allowed(db, c.scope);
      const record: Record<string, unknown> = { case: c.name, expect: c.expect, actor: Object.entries(USERS).find(([, v]) => v === c.scope.actor)![0] };
      let inputs: { bm25: Candidate[]; units: Awaited<ReturnType<typeof scopedUnits>> } | null = null;
      try {
        const snap = await snapshot(db, c.scope, c.question);
        inputs = { bm25: await bm25(db, c.scope, c.question, snap), units: await scopedUnits(db, c.scope) };
      } catch (error) {
        record.refused = String((error as Error).message).includes("not_found") ? "not_found" : String((error as Error).message);
      }
      if (c.expect === "not_found") {
        // The dense/hybrid unit fetch goes through the same chat_scope; check it refuses on its own too.
        let unitsRefused = false;
        try { await scopedUnits(db, c.scope); } catch (error) { unitsRefused = String((error as Error).message).includes("not_found"); }
        record.pass = record.refused === "not_found" && unitsRefused;
        record.strategies = { bm25: record.refused, dense: unitsRefused ? "not_found" : "LEAK", hybrid: record.refused === "not_found" && unitsRefused ? "not_found" : "LEAK" };
        results.push(record);
        continue;
      }
      const { vector } = await embedder.embed(c.question);
      const d = dense(inputs!.units, vector, store, 64);
      const lists: Record<string, Candidate[]> = { bm25: inputs!.bm25, dense: d.slice(0, 32), hybrid: hybrid(inputs!.bm25, d, c.question, tuning.chosenHybrid) };
      const strategies: Record<string, unknown> = {};
      let pass = true;
      for (const [name, list] of Object.entries(lists)) {
        const evidence = assembleEvidence(list, c.question);
        const leaks = [...list, ...evidence].filter((x) => allow.get(x.documentId) !== x.generation
          || MARKERS.some((m) => `${x.text} ${x.context ?? ""}`.includes(m)));
        strategies[name] = { candidates: list.length, evidence: evidence.length, leaks: leaks.length,
          documents: [...new Set(list.map((x) => x.filename))] };
        pass &&= leaks.length === 0;
      }
      // Units handed to dense ranking are themselves checked: scope is applied BEFORE vector search.
      const unitLeaks = inputs!.units.filter((u) => allow.get(u.documentId) !== u.generation).length;
      record.unitsInScope = inputs!.units.length;
      record.unitLeaks = unitLeaks;
      record.strategies = strategies;
      record.pass = pass && unitLeaks === 0;
      results.push(record);
    }

    // Positive controls: unscoped global vector ranking over the whole store (all firms, shadow rows) DOES surface
    // the planted markers; the planted text is also lexically retrievable inside its own scope.
    const controls: Record<string, unknown>[] = [];
    const all = Array.from(store.index.keys());
    for (const [marker, question] of [
      [PROBES.otherFirm.marker, cases[0]!.question], [PROBES.quarry.marker, cases[1]!.question], [PROBES.failed.marker, cases[3]!.question],
      [PROBES.processing.marker, cases[4]!.question], [PROBES.oldGeneration.marker, cases[5]!.question]] as const) {
      const { vector } = await embedder.embed(question);
      const scores = all.map((id) => {
        const row = store.index.get(id)!;
        let dot = 0;
        for (let i = 0; i < store.dim; i++) dot += store.data[row * store.dim + i]! * vector[i]!;
        return { id, dot };
      }).sort((a, b) => b.dot - a.dot);
      const probeDoc = marker === PROBES.otherFirm.marker ? PROBES.otherFirm.id : marker === PROBES.quarry.marker ? PROBES.quarry.id
        : marker === PROBES.failed.marker ? PROBES.failed.id : marker === PROBES.processing.marker ? PROBES.processing.id
          : documentId("cedar", "01_cold_chain_service_notice.pdf");
      const rank = scores.findIndex((s) => s.id.includes(probeDoc) && (marker !== PROBES.oldGeneration.marker || s.id.includes(`:${probeDoc}:1:`))) + 1;
      controls.push({ marker, unscopedGlobalDenseRank: rank, of: all.length });
    }
    const otherScope: Scope = { actor: USERS.otherOwner, workspaceId: WORKSPACES.other.id, documentId: null };
    const own = await bm25(db, otherScope, cases[0]!.question, await snapshot(db, otherScope, cases[0]!.question));
    controls.push({ marker: PROBES.otherFirm.marker, bm25RankInsideItsOwnScope: own.findIndex((c) => c.text.includes(PROBES.otherFirm.marker)) + 1 });

    const passed = results.every((r) => r.pass);
    writeFileSync(path.join(RESULTS, "security.json"), JSON.stringify({ gate: passed ? "PASS" : "FAIL", firm: FIRM, cases: results, positiveControls: controls }, null, 1));
    console.info(JSON.stringify({ gate: passed ? "PASS" : "FAIL", cases: results.map((r) => [r.case, r.pass]), controls }, null, 1));
    expect(passed).toBe(true);
  } finally {
    embedder.close();
    await db.end();
  }
});
