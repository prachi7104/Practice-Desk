# Practice Desk — independent retrieval architecture experiment: final report

Date: 2026-12-17 · Baseline: `bfa93a1` (a separate detached worktree) · Status: run locally; this is a curated copy, see the [README](../README.md#what-this-copy-contains).
Every number below is **measured** on the local experiment unless it is marked *estimate*. Detailed tables: `comparison.md`;
per-question cases: `failure-analysis.md`; data: `raw-results.json`, `per-query-results.csv`, `aggregate-results.json`, `performance.json`,
`security.json`, `grounding-controls.json`, `verification.json`; charts: `charts/`.

## 1. Executive summary

* On the frozen held-out set (55 answerable questions), **hybrid BM25 + dense retrieval** gave the most complete evidence:
  the final 8-item evidence set was complete for **0.836** of questions vs **0.727** for the released BM25 and **0.746** for dense alone.
  Group coverage was 0.882 vs 0.797 (BM25) and 0.794 (dense).
* The hybrid gain is **+10.9 percentage points** in complete evidence (95% grouped-bootstrap CI 2.0 to 21.7; 6 questions improved, 0 regressed) and
  **+8.5 pp** in group coverage (CI 0.3 to 17.9; 6 improved, 1 regressed). It meets the pre-registered "meaningful" rule on complete evidence by a
  small margin; the lower bound of the interval is close to zero, so the true improvement may be small.
* **Dense alone is not better than BM25** (coverage −0.3 pp, Hit@1 -12.7 pp) and fails the correctness gate: it loses exact-identifier and role
  questions BM25 answers (I05, I09, X02, X09). It wins on low-overlap paraphrases.
* All three strategies pass the **security gate** (12/12 isolation cases, zero leaks) when scope is enforced before vector scoring.
* Hybrid costs a model runtime in the request path: warm p50 **190 ms** vs **55 ms** for BM25 on this laptop, a ~33 s cold start for the Python
  runtime, ~0.7–0.8 GB of extra memory, and 3 KB per unit of vector storage. A CPU embedding model in a Vercel function was **not** shown to be feasible.
* **Recommendation: D — keep BM25 for the submission; adopt hybrid later**, behind a BM25 fallback, once an embedding runtime that fits the free-tier
  stack has been benchmarked with this harness. Practice Desk should **not** change before submission.

## 2. Research question

Would semantic (dense) or hybrid retrieval meaningfully improve on the released BM25 retrieval for Practice Desk's accounting questions —
in raw ranking, in the evidence an answer model actually receives, and without weakening tenant isolation, exact-identifier accuracy, role
associations or grounding — and is any improvement worth changing the released architecture? Sub-questions 1–10 of the brief are answered in
sections 11–22.

## 3. Current Practice Desk architecture

* One Next.js app on Vercel (region `bom1`), one Supabase project. Uploads are processed by a worker route (`/api/internal/jobs/run`, max 170 s)
  under lease tokens; output is published by `index_generation`.
* Retrieval (`RETRIEVAL_VERSION = "bm25-3"`): `chat_read_cache` (scope snapshot) → `public.chat_retrieve` (security-definer RPC calling
  `private.chat_scope`) ranks chunks and facts with BM25 over English lexemes plus exact-identifier (+8), identifier-name (+4.5), role (+2.8),
  temporal-clause (+2.5) and filename boosts, a page-diversity penalty, 32 ranked candidates and up to 12 name-follow bridge candidates →
  `assembleEvidence` keeps at most 8 items / 9,200 characters with role- and identifier-aware slots.
* Grounding (`ANSWER_VERSION = "source-bound-3"`): the model only selects facts or whole source sentences; the server renders every character,
  checks role, GSTIN ownership and cross-document manufacturer links, and refuses instruction-like text.
* Answer cache key: firm, workspace, document, normalised question and `RETRIEVAL_VERSION`.

## 4. Experimental methodology

* Isolated worktree at `bfa93a1`; experiment code in `evaluation/retrieval-experiment/` (untracked). Main checkout untouched.
* Local PostgreSQL 17 (127.0.0.1:54399, trust auth, database `phase4_retrieval_experiment`), all 18 released migrations applied verbatim except four
  pg_cron/pg_net statements, with stubs for Supabase's `auth`, `storage`, `vault`, `cron` and `net`. **Hosted Supabase was never contacted.**
* Corpus built by the released reader, extractor, fact and passage builders; scans replayed from saved OCR (no live Gemini OCR or generation).
* One shared evaluation loop: same snapshot, same authorisation path (`private.chat_scope`), same questions, same judgments, same released
  `assembleEvidence` for every strategy. Metrics are reported twice: on the raw ranked list and on the final evidence set.
* Decision criteria were written to `datasets/decision-criteria.md` after the held-out split was frozen and before any dense result existed.
* Statistics: paired grouped bootstrap (10,000 resamples, clusters = information needs, 39 clusters on held-out, seed 7).

## 5. Dataset construction

* Fixture pack: 15 files in 4 benchmark workspaces (Juniper Transit, Meridian Venue Works, Cedar Fulfilment, OCR and Recovery). The corrupted PDF is
  stored as a failed document. Benchmark corpus: **14 Ready documents, 48 pages, 1,040 retrieval units** (247 facts, 491 table rows, the rest passages and
  clauses; 177,417 characters). Probe workspaces (same-firm "quarry", other firm) hold identical copies and planted markers for security tests;
  13 shadow units (failed, processing, superseded generation) are never eligible.
* Questions were written independently from the source documents (text extracted separately with PyMuPDF; three scans inspected as images), not from
  retrieval output. 80 new questions in 7 categories (direct, paraphrase, identifier, clause, multi-document, ambiguity, unsupported) plus 12 known
  questions copied from `tests/unit/chat-fixtures.test.ts`.
* Each answerable question lists **evidence groups** (all must be covered for "complete"); each group lists acceptable alternatives (file, page,
  section, kind, role, value or text pattern). Distractors are recorded. `judgments.run.ts` confirmed every group is satisfiable in its workspace corpus.
* Split by information need (no need spans both sets), stratified by category, seed 20261217: **development 19** (17 answerable), **held-out 61**
  (55 answerable, 6 unsupported), **known 12** (11 answerable). Held-out SHA-256 (file + groups):
  `9930ec4a044d28412733be04a3f09e5130ac02c3f01f24735dbc3b6506ea9398`.

## 6. Model selection

Local, offline, CPU models from the Hugging Face cache (no downloads, no external embedding service, no documents sent anywhere):
`BAAI/bge-small-en-v1.5` (384-d), `intfloat/e5-small-v2` (384-d), `BAAI/bge-base-en-v1.5` (768-d), with their documented query/passage prefixes,
L2-normalised. Two input formats: `mirror` (the exact text BM25 indexes) and `section` (heading prepended). No unit exceeded 512 tokens (max 182),
so nothing was truncated. bge-base was chosen on development raw Recall@8 (0.809 vs 0.691 bge-small, 0.529 e5-small); the `section` format did not help.

## 7. BM25 implementation

Not re-implemented: the experiment calls the released `public.chat_retrieve` with the arguments the chat route builds (`queryTerms`,
`requestedParties(...).roles`, `wantsDeadline`, `wantsIdentifiers`) and then the released `assembleEvidence`. Fidelity check: on the 11 answerable known
questions BM25's final group coverage is 1.000, as in the released unit tests.

## 8. Dense implementation

* `experiment.retrieval_units(actor, workspace, document)` (experiment-only SQL) returns every retrieval unit BM25 can see, built from the same CTEs as
  `chat_retrieve` and gated by the same `private.chat_scope`: tenant, workspace membership, document filter, Ready status and published generation are
  enforced **before** any vector is scored. Execute is granted to `service_role` only.
* Exact cosine similarity in process over the authorised units (pgvector is not installed in the local PostgreSQL, so no approximate index was used
  or measured). Missing vectors raise an error rather than being skipped. Ties are broken by id. Output is shaped as `Candidate` objects, so the
  released assembly, source boxes and grounding apply unchanged.

## 9. Hybrid implementation

Weighted Reciprocal Rank Fusion: `score = w_bm25/(k + rank_bm25) + w_dense/(k + rank_dense)` over BM25's ranked (non-bridge) candidates and the
top-`depth` dense candidates, capped at 32, then BM25's bridge candidates appended unchanged, then `assembleEvidence`. An optional "identifier guard"
(pin BM25 candidates containing an exact identifier from the question) was tested. Chosen: **k=10, dense depth 64, weights 1:1, guard off**.

## 10. Development-set tuning

Stage 1 (model/input) and stage 2 (54 hybrid configurations) used only the 17 answerable development questions. Development results:
BM25 coverage 0.838, dense 0.809, hybrid 0.868. Four hybrid configurations tied on coverage, Recall@8 and MRR@8; the pre-registered simplicity rule
selected 1:1 weights with the guard off. `verify.py` confirms `tuning.json` contains no held-out question.

## 11. Held-out results

Answerable n = 55 for every value.

| Strategy | Hit@1 | Hit@3 | Hit@5 | Hit@8 | P@5 | R@5 | R@8 | MRR@8 | nDCG@8 | Final coverage | Final complete |
|---|---|---|---|---|---|---|---|---|---|---|---|
| BM25 (released) | 0.618 | 0.727 | 0.764 | 0.836 | 0.269 | 0.708 | 0.789 | 0.687 | 0.689 | 0.797 | 0.727 |
| Dense (bge-base) | 0.491 | 0.691 | 0.746 | 0.836 | 0.240 | 0.702 | 0.782 | 0.599 | 0.628 | 0.794 | 0.746 |
| Hybrid (RRF) | 0.564 | 0.800 | 0.855 | 0.927 | 0.291 | 0.775 | 0.882 | 0.696 | 0.719 | 0.882 | 0.836 |

Paired differences (pp, 95% grouped-bootstrap CI, improved / regressed questions):

| Comparison | Recall@8 | MRR@8 | Hit@1 | Final coverage | Final complete |
|---|---|---|---|---|---|
| hybrid − BM25 | +9.3 [0.6, 19.9] 8/1 | +0.9 [−8.4, 10.9] | −5.5 [−18.8, 6.9] 3/6 | +8.5 [0.3, 17.9] 6/1 | +10.9 [2.0, 21.7] 6/0 |
| dense − BM25 | −0.7 [−12.2, 11.1] 7/8 | −8.8 [−19.3, 1.8] | -12.7 [−24.5, 0.0] 4/11 | −0.3 [−10.5, 10.0] 5/8 | +1.8 [−8.9, 11.9] 5/4 |
| hybrid − dense | +10.0 [4.0, 17.2] | +9.7 [3.0, 16.5] | +7.3 [−2.1, 15.8] | +8.8 [3.2, 15.5] | +9.1 [2.1, 16.7] |

Relative change, hybrid vs BM25: complete evidence +15% (0.727 → 0.836), group coverage +11%. Hybrid puts the first relevant item at rank 1 slightly
**less** often than BM25 (Hit@1 0.564 vs 0.618) but gets more of the needed items into the top 8. Ablations on held-out: hybrid with k=60/depth 32 reaches
the same complete rate (0.836); hybrid with bge-small reaches 0.800; the identifier guard lowered quality (0.782); no dense-only variant beat BM25.

On the 11 known BM25 regression questions hybrid kept BM25's 1.000 coverage; dense alone fell to 0.682.

## 12. Category-level results

Held-out final complete rate (n per category is small — read as direction, not proof):

| Category | n | BM25 | Dense | Hybrid |
|---|---|---|---|---|
| Direct | 8 | 0.750 | 0.750 | 0.875 |
| Low-overlap paraphrase | 12 | 0.667 | 0.917 | 0.833 |
| Exact identifier | 9 | 1.000 | 0.778 | 1.000 |
| Clause | 10 | 0.900 | 0.900 | 0.900 |
| Multi-document | 11 | 0.455 | 0.455 | 0.727 |
| Ambiguity | 5 | 0.600 | 0.600 | 0.600 |
| Financial (tag) | 10 | 0.600 | 0.600 | 0.700 |

By lexical overlap: on the 13 low-overlap questions coverage was 0.654 (BM25), 0.885 (dense), 0.846 (hybrid); on the 42 normal ones 0.841, 0.766, 0.893.
Answers to research questions 2–4: BM25 struggles on vocabulary mismatch; dense fixes most of those; dense regresses on exact GSTINs and invoice
references (I05, I09) and on role questions (X02); clause questions were unaffected.

## 13. Multi-document evidence completeness

Multi-document questions are where hybrid helps most: complete 0.455 → 0.727 (3 improved, 0 regressed), coverage +15.2 pp. The gains (X04, X07, X10) come
from fusion surfacing the second document's item that BM25 ranked just below the 8-item cut. The single hybrid coverage regression is also multi-document
(X03: the credit note's seller fact ranked 9th and assembly dropped it). Three multi-document questions stay incomplete for every strategy (X01, X03, X06):
role parsing ("who sold us") and the 8-item limit, not the ranking model, are the limits there. Raw Recall within the 32 candidates is similar for all
strategies (BM25 0.933, dense 0.900, hybrid 0.924), so the difference is mostly about **which** items reach the top 8.

## 14. Security and tenant isolation

`security.json` — **PASS** for BM25, dense and hybrid, 12/12 cases:
cross-firm copies with identical names and GSTINs and a planted note; same-firm other-workspace copies; failed document; processing document;
superseded generation of a Ready document; document filter; query text that tries to widen scope or names other workspaces' GSTINs; and three
not-authorised actors (unassigned accountant, document filter into another workspace, other firm's owner), where both the BM25 path and the units
function refuse with `not_found`. Every returned candidate and every evidence item belonged to an authorised, Ready, published-generation document.
**Positive controls:** with scope removed, global dense search ranks every planted probe **#1 of 1,463**, and BM25 ranks the other-firm probe #1 inside
its own firm — so zero leaks means scope worked, not that the probes were unattractive. The safety comes from scoping **before** scoring; a production
vector index must preserve that order (filter by workspace and generation in the same query, never post-filter a global top-k).

## 15. Grounding compatibility

Retrieval and grounding were measured separately with the released validator, unchanged.
* Probe questions (held-out, 22 with grounding probes): evidence available for 15 (BM25), 16 (dense), 17 (hybrid); accepted answers 13 / 14 / 15.
  The same two (P01, C11) are rejected despite evidence for every strategy — a validator property, not retrieval.
* Controlled tests (`grounding-controls.json`, 15/18 as desired): number, unit, direction and negation mutations are rejected; seller-for-manufacturer and
  foreign-GSTIN selections are rejected; the cross-document manufacturer GSTIN link is accepted; a missing role becomes `partial`; instruction-bearing
  items are uncitable. Three limits, all present today with BM25: a true but overridden clause (§1.2's 30 days for a cold-chain question) is accepted;
  a true but unrelated interval (§9.2's 20 business days) is accepted on lexical topicality; a correct negative rule ("does not waive") cannot be cited.
* Unsupported questions: retrieval always returns 8 items; in the worst case a true-but-irrelevant selection is accepted for 3 of 6 questions
  (BM25, hybrid) or 4 of 6 (dense).
* Hybrid needs no grounding change. Its candidates are ordinary `Candidate` objects with the same source boxes.

## 16. Performance measurements

Laptop: Windows 11, 12 logical CPUs, 8 GB RAM, Node 24.11, local PostgreSQL 17 over loopback. 3 repetitions × 61 held-out questions after a warm-up.
**No network hop to Supabase and no serverless cold start are included.**

| | p50 | p95 | max |
|---|---|---|---|
| BM25 end-to-end | 55 ms | 92 ms | 147 ms |
| Dense end-to-end | 138 ms | 180 ms | 323 ms |
| Hybrid end-to-end | 190 ms | 283 ms | 651 ms |

Hybrid stages (p50): snapshot 3 ms, BM25 RPC 45 ms, scoped-units fetch 62 ms (experiment stand-in for a vector query), query embedding 71 ms (bge-base,
CPU), ranking + fusion 2 ms, assembly 0.2 ms. Throughput at 1/2/4 concurrent clients: BM25 16.7 / 34.5 / 69.5 q/s; hybrid 5.2 / 9.4 / 12.2 q/s (one
embedding process). Embedding runtime: process start to ready 32.6 s (bge-base) and 35.4 s (bge-small), almost all of it importing torch and
sentence-transformers; model load 0.5–0.7 s; warm query 77 ms (bge-base) / 38 ms (bge-small); peak RSS 689–784 MiB (bge-base) and 541 MiB (bge-small).
Storage: 1,463 vectors = 4.29 MiB (bge-base) / 2.14 MiB (bge-small) vs 1.38 MiB for the chunks table and its indexes; model weights 418 MiB / 127 MiB.
Indexing: embedding the whole corpus took 135 s (bge-base) and 32 s (bge-small) of wall time on this CPU.

## 17. Failure analysis

See `failure-analysis.md`. In short: dense wins are vocabulary mismatches (P05 "sensor warning time" → "alert timestamp", P10 "mill" → manufacturer,
P11 "lumber bill" → timber invoice); dense losses are exact identifiers among near-identical register rows (I05, I09) and role questions (X02); hybrid keeps
almost all of both and adds fusion-only wins (D10, X10). Hybrid's regression (X03) is an evidence-assembly slot competition. Eight questions fail for all
strategies because of role parsing ("sold", "issued"), clause headings that live only in the parent section (C01), an unlabelled scan line (D09), line items
crowding out totals (P12) and three-role questions exceeding 8 slots (X01). No failure was caused by an OCR misread.

## 18. Production deployment feasibility

* **Query-time embedding is the blocker.** The chat route is a Vercel function (max 55 s). The measured CPU runtime needs ~0.7–0.8 GB and a ~33 s
  cold start in Python; a Python/torch model is not deployable in the Next.js function, and this experiment did **not** test any serverless runtime.
  A desktop result does not prove serverless feasibility.
* Plausible but **untested** routes: (a) an ONNX build of a small model in the Node function (bge-small weights are 127 MiB in fp32 here; cold start and
  bundle limits unmeasured); (b) Supabase Edge Functions' built-in small embedding model (a different model — it would need its own run of this benchmark);
  (c) a hosted embedding API — excluded here because it sends document text to another service and may not be free; it would be a privacy decision.
* **Index-time embedding** belongs in the worker (`/api/internal/jobs/run`, 170 s budget): it has the same runtime problem, plus backfill of existing
  Ready documents.
* **Storage:** pgvector is available on Supabase; at this corpus's density (*estimate*) 1,000 documents ≈ 74k units ≈ 218 MiB of bge-base vectors before
  index overhead, against a 500 MB free database. A 384-d model halves that.
* Conclusion: not deployable on the current free stack without new, unmeasured infrastructure.

## 19. Cost and complexity trade-offs

| | BM25 (today) | Hybrid |
|---|---|---|
| New dependencies | none | embedding runtime (model, ONNX/torch or hosted service), pgvector |
| Memory | none extra | ~0.5–0.8 GB per embedding process (measured, CPU) |
| Request latency (local) | 55 ms p50 | 190 ms p50; plus a cold start if the runtime is per-request |
| Storage per unit | text + GIN index | + 1.5 KB (384-d) or 3 KB (768-d) fp32 |
| Indexing | SQL on publish | + embedding every unit; backfill of existing documents; re-embed on model change |
| Failure modes | one | + embedding timeouts, partial vectors, model/version drift |
| Quality (held-out complete) | 0.727 | 0.836 |

## 20. Recommended architecture

**D — Retain BM25 now; adopt hybrid BM25 + dense as a future improvement**, with BM25 as the fallback whenever vectors or the embedding runtime are
unavailable. Pair it with three strategy-independent fixes that the failure analysis shows matter as much as the ranking model: role parsing for
"sold/issued/supplier", indexing a clause's parent heading, and an assembly rule that keeps one slot per document a question names.

## 21. Reasons for rejecting other approaches

* **A (BM25 only, permanently):** rejected as the long-term answer — hybrid measured better complete evidence (+10.9 pp, 0 regressions) and passes both gates.
* **B (replace BM25 with dense):** rejected — no gain in coverage (−0.3 pp), worse Hit@1 (-12.7 pp) and MRR, fails the correctness gate on exact
  GSTINs and invoice references (I05, I09) and roles (X02, X09), and loses known BM25 fixes (known coverage 0.682).
* **C (adopt hybrid now):** rejected for the submission — no tested free-tier embedding runtime, new failure modes and backfill, a submission deadline of
  18 Dec 2026, and an improvement whose interval lower bound (2.0 pp) is far below the 10 pp bar; 55 questions over 14 documents is a small basis for an
  architecture change.
* **E (other):** BM25 tuning such as synonym lists was not adopted: the observed vocabulary gaps are fixture-specific and the project forbids fixture rules in application code.

## 22. Remaining limitations

* Small benchmark: 55 held-out answerable questions, 39 information needs, 14 documents from one synthetic fixture pack. Category n is 5–12.
* One author wrote the questions and judgments; independence was protected by writing from the source text, not retrieval output, but not by a second annotator.
* Only three small/base English models were tested; no multilingual, larger or fine-tuned model; no reranker.
* Dense search was exact in-process scoring; pgvector/HNSW recall and latency were not measured. Latency excludes network and serverless effects.
* Grounding was evaluated with programmatic selections, not live model answers (no Gemini quota used), so end-to-end answer accuracy is not measured.
* Hybrid parameters were tuned on 17 development questions; ties were broken by a simplicity rule.
* Even with hybrid, 8 held-out questions remain incomplete and the validator accepts true-but-irrelevant selections for some unsupported questions.

## 23. Reproduction instructions

Full, step-by-step commands are in `evaluation/retrieval-experiment/README.md` (environment, package versions, model revisions, seeds). In order:
create the loopback PostgreSQL cluster and run `src/setup-db.mjs`; `python/author_benchmark.py` (questions and frozen split); `corpus.run.ts` and
`judgments.run.ts`; `python/embed.py corpus` and `queries` for each model; `tune.run.ts` (development only); `benchmark.run.ts` (BM25, dense, hybrid,
ablations); `security.run.ts`, `grounding.run.ts`, `perf.run.ts`; then `python/analyze.py`, `charts.py`, `comparison.py` and `verify.py`.
No step needs hosted Supabase, a paid API or network access once the models are in the local cache.

## 24. Proposed integration plan (future — not justified before submission)

Only when an embedding runtime that fits the deployed stack has been benchmarked with this harness:
1. **Schema:** `public.unit_embeddings(firm_id, workspace_id, document_id, generation, unit_kind, unit_id, model_id, dims, embedding vector(n))`, RLS on,
   select-only grants, composite foreign keys to the document and generation; HNSW (cosine) index; writes only through a security-definer function with lease token.
2. **Versioning:** `model_id` (hub id + revision + input format) stored per row; `RETRIEVAL_VERSION` → `hybrid-1`, which invalidates cached answers.
3. **Worker:** embed after extraction, checkpoint per page, publish vectors with the same generation switch as chunks (atomic); a partially embedded
   generation is not eligible; retries resume from the checkpoint.
4. **Backfill:** a low-priority job per Ready document with a per-firm budget.
5. **Query:** one RPC that applies `chat_scope`, Ready and generation filters *inside* the vector query, returns dense ranks, fuses with BM25 in SQL
   or TypeScript, and falls back to BM25 when vectors or the runtime are missing (and records that in the response).
6. **Tests:** this security suite (including positive controls), the known BM25 questions, the held-out benchmark as a regression gate, and the database
   definer-function check.
7. **Rollback:** flip `RETRIEVAL_VERSION` back to `bm25-3`; vectors are additive and can be dropped.
*Estimate:* several days of work; the highest-risk parts are the serverless embedding runtime, backfill under free-tier limits, and keeping scope
inside the vector query.

## 25. Final verdict

* **Best strategy by measured retrieval quality:** hybrid BM25 + dense (RRF k=10, bge-base) — complete evidence 0.836 vs 0.727 (BM25), +10.9 pp
  [2.0, 21.7], 6 improved, 0 regressed; passes the security and correctness gates.
* **Best strategy by practical production suitability:** the released BM25 — no new runtime, 55 ms p50 locally, no backfill, already deployed and tested.
* **Are they the same?** No.
* **Should Practice Desk change before submission?** No. The gain is real but modest and uncertain, and the deployment path is untested.
* **Worth keeping in the repository (later, as evaluation material only):** `evaluation/retrieval-experiment/` source (`src/`, `python/`, `sql/`),
  the datasets (`development.json`, `held-out.json`, `expected-evidence.json`, `corpus-manifest.json`, `decision-criteria.md`, `freeze.json`), the
  Markdown reports, charts and the small aggregate JSON files. `.vercelignore` already excludes `evaluation/` from deployments.
* **Keep out of the production codebase:** the local database and stubs, vector files and model caches (`.work/`), the 15 MB `raw-results.json`
  (regenerable), the `experiment.retrieval_units` SQL, the Python embedding service, and any dense or hybrid code path in `src/`.
