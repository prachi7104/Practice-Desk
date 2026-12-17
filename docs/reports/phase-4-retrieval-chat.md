# Phase 4 retrieval and chat

The local branch starts at 9f9b99d, after the Phase 3 checkpoint, shared chat budget, viewer contract and saved OCR fixture evaluation. The feature migrations follow `20261218030000_chat_calls.sql`. The hosted database and deployment were outside the scope of this run.

## Routes and storage

- `/w/[workspaceId]/chat` is linked from Documents. Choose all Ready documents or a single Ready document. History is scoped to the signed-in user and workspace; prior questions are never model input. Citations link to the inspector's existing page, line and box parameters.
- `GET /api/workspaces/[workspaceId]/chat` returns up to 20 recent question/result pairs. If the index or selected document scope changed, the historical question remains visible and its result is withheld.
- `POST /api/workspaces/[workspaceId]/chat` accepts `{ question, documentId? }` and returns a saved message with status, validated claims, evidence, processing counts and reuse indicators. Questions are limited to 500 characters. A publication race returns `409 index_changed`; provider failure returns a saved result with ranked citations and an unavailable reason.
- `20261218040000_retrieval.sql` adds the scope and BM25 RPC. `20261218050000_chat.sql` adds private session, message and cache tables, the three chat RPCs and a cleanup job. On the server, workspace and selected-document guards run before a lookup. Each definer RPC independently checks the verified actor. Authenticated users have no direct access to these tables or RPCs.
- Chat uses the configured Gemini model, Phase 3's provider quota parsing and the existing `reserve_chat_call` / `finish_model_call` budget. The text adapter leaves the OCR transport intact. One question uses at most one model call. The workspace page link is the only existing application file Phase 4 changes.

## Ranking and cache behavior

BM25 uses PostgreSQL English lexeme positions, including workspace or selected-document document frequencies and mean passage length. It ranks individual table rows, clauses, text blocks aligned to saved paragraph boundaries, and source-linked facts. Exact identifiers, document title terms and explicit roles or deadlines influence ranking. A bounded name follow checks structured facts for an exact printed-name link and keeps distinct registrations in the evidence. Parent headings, adjacent clauses or table headers provide orientation; they carry a source link when the adjacent text has its own location.

On a miss, PostgreSQL prepares the selected Ready corpus and computes term statistics in the RPC. It reuses stored chunk vectors and constructs vectors for split rows, paragraphs and facts. Work scales with the selected published corpus and its lexeme occurrences, subject to Phase 3's document count and per-firm output caps. Up to 44 candidates leave PostgreSQL, and at most eight source excerpts with 9,200 content characters go to Gemini. Individual fixture retrievals took 112–198 ms locally, including a new `psql` process for each retrieval. Larger or concurrent production corpora were outside this measurement.

Cache keys bind firm, workspace, optional document, normalized question, ranking version, authorized document/generation scope and index version. Answer entries also require the same Gemini model and answer schema/prompt version. Snapshot checks occur on lookup, retrieval and finalization. Finalization takes a shared workspace row lock against publication; a mismatched snapshot cannot store an answer or return one as current. Entries expire after 15 minutes with caps of 200 per workspace and 600 overall. Completed Ready-only evidence can be reused following a provider failure. Failed generation, invalid claims and partial answers do not populate the answer cache. History keeps up to 20 exchanges per user/workspace, 1,000 overall, for up to 14 days.

Claim checks cover source IDs, literal quotes, numeric and date anchors, duration units, exact identifiers and role/name associations. An ambiguous registration can be presented with separately sourced alternatives. These deterministic checks do not establish full semantic entailment; the viewer displays source wording and context for review.

## Fixture evidence

| Query | Observed evidence |
|---|---|
| Juniper steel, timber and safety footwear | Northforge Steelworks, Cedarline Timber Company and Dockstep Industrial Footwear, each on page 1 of its invoice |
| Juniper timber GSTIN | `05DEMOX0205T1ZX` in the seller block of the timber scan, page 1 |
| Meridian distributor and manufacturer | Rivetlane Metals Distribution and Arcbeam Rolling Works on distributor invoice page 1 |
| Meridian manufacturer GSTIN | `05DEMOX0105A1ZX`, page 1 of the separate Arcbeam registration; deterministic claim verification used both PDFs |
| Meridian shared counterparty name | Eight distinct Mallowleaf Events GSTINs from the register on pages 1–6 |
| Cedar delay claim, notice vs agreement | Agreement §13.2 on page 13 requires receipt within 14 calendar days of the scheduled delivery date and overrides the standard deadline in Section 01. The service notice records the incident and refers the deadline to the agreement. |
| Cedar paraphrases and clause lookup | §13.2 ranked 2nd, 1st and 1st for three paraphrases, and 1st for the direct clause lookup |
| Unsupported question and document filter | No evidence for the constellation question. Notice-only search returned no agreement citation. |

The fixture suite uses the actual PDFs and the Phase 3 reader, extraction, facts and passage builder. Its OCR is replayed from `evaluation/answers`. Output validation and provider outage checks use deterministic responses. No live Gemini inference was used for this phase.

## Verification and integration

The unit suite passed 132 tests. The opt-in PostgreSQL suite passed separately, including the real worker publication RPC, cache invalidation, cache reuse and denied access. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. For the opt-in fixture and SQL boundary check, point `PHASE4_TEST_DATABASE` at a disposable loopback PostgreSQL database with `phase4` in its name and the project migrations installed. Set `FIXTURES_DIR` to the extracted UBI fixture directory, `PHASE4_SAVED_OCR` to `evaluation/answers` and optionally `PHASE4_PSQL` to the psql executable. Run `npm test -- --disableConsoleIntercept tests/unit/chat-fixtures.test.ts`. The evaluation creates and deletes isolated test records. This run used PostgreSQL 17 with stubs for the Supabase Auth table and scheduled jobs. Authenticated browser sign-in, PostgREST deployment, scheduling and live Gemini still need smoke checks in an integrated environment.

For release, integrate this branch after the Phase 3 budget and inspector changes, apply both Phase 4 migrations in the approved deployment workflow, and regenerate Supabase types there. The app keeps the new RPC result shapes locally until that type regeneration. Verify sign-in, publication, a cited answer, repeat-query reuse and the provider fallback in the integrated environment before deployment.
