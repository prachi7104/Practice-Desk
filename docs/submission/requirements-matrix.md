# Requirements matrix

Maps each requirement in the assignment brief to where it is built, what proves it, and how a reviewer can see
it. Two commits matter and they differ. **Deployed application and development repository:** private main
`5c447ba` (Phase 7 and its final hardening, CI run green), deployed to production with build id `5c447ba278eb` shown by `/api/health`,
hosted migrations up to `20261219030000_retrieve_named_roles.sql`. Earlier releases: `16818a3` (Phase 6
deployment), `6848fd1` (final remediation). The submission repository has its own history, so its commit differs.
It is matched to this tree by a source manifest; see the
[Phase 7 report](../reports/phase-7-competitive-hardening.md).

**Evidence kinds** used below:

| Tag | Meaning |
|---|---|
| Unit | `npm test`, no network (232 passed, 1 skipped at Phase 7) |
| Integration | `npm run test:integration`, real signed-in sessions against a database and the built app. CI runs all of it on a throwaway Supabase stack. In Phase 4 it also ran against production: 85 passed, 22 skipped by design, 0 failed |
| Fixture DB | `tests/unit/chat-fixtures.test.ts`: real fixtures, the production reader, publish function and ranking SQL on a throwaway local PostgreSQL, saved OCR replayed |
| Offline eval | `npm run eval` with saved OCR answers ([results](../../evaluation/results/offline.md)) |
| Live eval | `npm run eval:live` against production with real Gemini calls, 2026-12-17 ([results](../../evaluation/results/live.md)) |
| Live chat | Six chat requests with real Gemini on a production build against the hosted database ([Phase 4 integration](../reports/phase-4-integration.md#live-gemini-gemini-35-flash-lite-free-tier)) |
| Local browser | Playwright on a production build against a disposable local Supabase stack, with replayed OCR and a deterministic chat stub ([Phase 5](../reports/phase-5-integration.md), [Phase 6](../reports/phase-6-submission-preparation.md)) |
| Unfamiliar eval | `npm run eval:unfamiliar`: original synthetic documents in new layouts ([unfamiliar](../../evaluation/unfamiliar/README.md)) |
| Benchmark | `npm run eval:retrieval`: 46 questions with tuning and held-out splits ([benchmark](../../evaluation/retrieval/README.md)) |
| Capacity | 50 unique PDFs in one client on the local stack ([capacity](../../evaluation/capacity/README.md)) |
| Demo | Steps in the [demo guide](demo-guide.md) |

Status is **Met**, **Partly met** (works, with a stated limit) or **Not met**. "Evidence gap" means the feature
exists but was not shown in that setting.

## 1. Multi-tenant access (20%)

| Requirement | Implementation | Evidence | Demo | Status | Limitation |
|---|---|---|---|---|---|
| Firms are isolated from each other | RLS on every table ([LLD](../../LLD/README.md#who-may-do-what-in-the-database)); writes only through `security definer` functions that check `p_actor`; composite foreign keys carry `firm_id` | Integration: `database.test.ts` "[6] another firm is invisible, even by id", "the database refuses rows that mix practices…"; `app.test.ts` "404 is identical for another firm's workspace…"; tests that break a policy on purpose to prove the guard holds | E | Met | A copied access token can read through the Data API for up to an hour after sign-out (still only its own rows) |
| Owner/admin create client workspaces and assign people | `create_workspace`, `assign_workspace_member` RPCs; Team members page | Integration: `app.test.ts` "managers open every workspace; assigned people open theirs", "will not assign someone from another firm" | E | Met | Members cannot be removed from a firm yet |
| Accountants see only assigned workspaces | `workspace_memberships` + `private.i_can_read_output`; `requireWorkspace` guard | Integration: "[5] an accountant cannot fetch an unassigned workspace…"; Phase 4 smoke: accountant 404 on Meridian chat, history, question API, document and page image; Local browser: accountant overview lists only Juniper | E | Met | |
| Client users only their own workspace; upload and chat | Role `client`; no Retry, no team page | Integration: "client users cannot retry…"; Local browser: client sees failure but no Retry, team page 404 | E | Met | |
| Sign-up never grants another firm's access | Sign-up creates no membership; invites are hashed secret links, single use, role- and workspace-bound | Integration: "has no access to any firm, whatever its metadata claims", "[13] concurrent redemptions of one link let exactly one person in", invite expiry/withdrawal tests | E | Met | Emails are not verified (by choice, so reviewers can sign up) |
| Server-side boundary for files, status, extracted data, chat history, search, exports, citation links | Every route starts with `requireWorkspace`/`requireDocument`; originals only through 60-second signed links; page images, export and citations check the document's workspace | Integration: "unassigned colleagues and other practices get 404 from every route", "links to originals stop working within a minute"; Phase 4 smoke: a Juniper question naming a Meridian document is 404 | E | Met | |
| Switching workspace never reuses another workspace's chat context | `private.chat_sessions` one per `(workspace, user)`; cache key includes firm and workspace; the model sees no earlier questions | Unit: `chat-mutations`, `chat-workflow`; Phase 4 smoke: accountant's Juniper history empty, owner's questions not shown | E | Met | |

## 2. Document extraction (20%)

| Requirement | Implementation | Evidence | Demo | Status | Limitation |
|---|---|---|---|---|---|
| Transcription in reading order, digital and scanned | `src/lib/processing` (PDF.js text by position); Gemini for scans, photos, embedded pictures; orientation detected | Offline eval: 29/29 text snippets on the right page; the rotated timber photo read with `Turn` = yes | A | Met | Model boxes are approximate |
| Tables as rows and cells | Row grouping by position; `items` with column headings | Offline eval: 318/318 rows found, 502/502 checked cells under the right heading, 173/173 register rows exact in every cell | A | Met | Cell checks cover selected rows of most invoices, all timber rows, the receiving log and the whole register; not every cell of every document |
| Handwriting flagged, not trusted | `handwriting`, `illegible`, `handwritten_table` warnings; `review_count`; unreadable marks kept as unreadable | Offline eval: 8/9 notes read as written, every expected handwriting warning raised (14/14 warnings overall) | A | Partly met | Model readings of handwriting vary between calls (one note misread in the flat photo) |
| Invoice fields: parties, numbers, dates, currency, totals | `src/lib/extraction/schema.ts`; seller, buyer, consignee, manufacturer, registration | Offline and live eval: 69/69 fields | A, B | Met | |
| Missing values are not zero | Optional fields absent from the record; the inspector shows "Not stated" | Unit: `extraction.test.ts`, `inspector-amount.test.ts` | A | Met | |
| Totals reconciled; mismatch reported, not corrected | Decimal reconciliation; `total_mismatch` with the difference | Offline eval: 9/9 invoices' rows sum to the printed net; timber scan out by 75.00, scanned invoice by 10.00 | A | Met | |
| Provenance: document id, 1-based page, box or text anchor | Every field, row and fact cites page and lines; boxes where available | Unit: extraction tests; Local browser: inspector highlights the source region | A | Met | Passages carry page and line range, not boxes |
| JSON export | `/api/documents/[id]/export` | Integration and Live eval read results back from the export | A | Met | |
| Pipeline explained | [HLD](../../HLD/README.md#from-file-to-ready), [LLD](../../LLD/README.md#reading-pages) | — | — | Met | |

## 3. Background processing and scale (25%)

| Requirement | Implementation | Evidence | Demo | Status | Limitation |
|---|---|---|---|---|---|
| Stable id at once; Queued, Processing, Ready, Failed | `finalize_upload` creates document and job in one transaction and returns the id (202) | Integration: "returns an id at once, then reads every page and publishes" | A, D | Met | |
| Failure says whether extraction or indexing failed | `failed_stage`, `error_code` | Integration: "publishes a whole document or nothing, and the failure is reported as indexing"; Local: `pdf_damaged` at stage `extraction` | D | Met | |
| Earlier documents stay searchable while others process or fail | Readers see only `index_generation`; Ready documents keep their reading during a refresh | Integration: "finished documents stay readable while others are processed or fail"; Phase 6 local test: question answered from Ready documents while a scan processed | D | Met | |
| Same bytes not duplicated; same filename is not the same document | Unique `(workspace_id, sha256)` | Integration: "same bytes, same client…", "same name, different bytes…", "uploaded five times at once: one document and one job"; Phase 6 local test: re-upload gave "Already here…", one row, no duplicate evidence | D | Met | Duplicates are per client workspace, by design |
| Safe retry; a broken file does not block others | `retry_document`; permanent vs transient errors; three attempts with back-off | Integration: "a damaged file fails with a reason and does not hold up a good one", "stops after three temporary failures…" | D | Met | |
| Survives restarts; no infinite loop | Postgres queue, 180 s leases, page checkpoints, 24 h deadline, scheduler every minute | Integration: "a worker that lost its lease can do nothing, and the next one continues from its pages", "a job nobody could run for a day fails…" | — | Met | |
| Atomic publication; stale workers rejected | `publish_document` in one transaction; lease token on every write | Integration: "refuses to publish with a page missing", lease tests; Phase 4 smoke: "Read again" moved the index and superseded old citations | F | Met | |
| Per-firm fairness | At most 2 jobs, 1 per firm; claim picks the firm served longest ago | Integration: "runs at most two jobs, and one per practice…", "serves practices in turn…" | D | Met | A large batch is slow on the free plan |
| Up to 50 PDFs per client, plus PNG/JPEG | `private.limits`: 50 PDFs and 50 images per client, 10 MB, 60 pages | Integration: "a full client refuses before storing anything…", "the document limit holds when uploads finish at the same moment"; Capacity: 50 unique PDFs Ready in 21.7 s through the upload screen, 51st refused (local) | — | Met | The browser takes 20 files per selection; 50 real files were not uploaded in one demo |
| Operational signals | `practice_metrics`: queue counts, oldest wait, failures by stage, durations, model calls, reuse and latency, for a practice's owners and admins ([LLD](../../LLD/README.md#processing-health)); Processing health panel on the overview | Integration: role, cross-practice and forged-id denials; counts equal the practice's own documents | Overview | Met | No service-wide view or alerting |
| Architecture: assumptions, scaling, signals, cost, dependency failure | [HLD Scale and operations](../../HLD/README.md#scale) | — | — | Met | Capacity figures beyond the prototype are estimates, not measurements |

## 4. Retrieval and answers (15%)

| Requirement | Implementation | Evidence | Demo | Status | Limitation |
|---|---|---|---|---|---|
| Only Ready documents, within the workspace (or one document) | `chat_retrieve` snapshot; document filter re-checked server-side | Fixture DB; Phase 6 local test: the processing scan was counted but not searched | B, D | Met | |
| Passage with parent context and page citation | Rows bring headers, clauses their headings; citation to page, lines and box | Fixture DB; Live chat answers cited the agreement p. 13 | C | Met | |
| Seller vs manufacturer vs GST registrant vs bill-to | Facts carry roles; manufacturer→registrant link by printed name | Live chat Q3 (Meridian), Q5 (Juniper); Fixture DB role tests | B | Met | Only exact-name links between documents |
| A clause in the middle of a long agreement | Clause passages with section paths; BM25 with deadline and title boosts | Live chat Q1: §13.2, page 13; Fixture DB: §13.2 ranked 1st–2nd for paraphrases | C | Met | Word matching only, no embeddings |
| "Not found in the indexed documents" | `not_found` when nothing is retrieved; `unverified` when nothing could be checked | Fixture DB: no evidence for an unrelated question; Live chat Q6: nothing invented | F | Partly met | A model that declines shows "could not verify", not "not found" (see evaluation) |
| Conflicts shown | Two comparable statements (same wording apart from their values, same heading, no stated precedence or amendment) give status `conflict` with both cited (`src/lib/answers/grounding.ts`). Several GSTINs under one name are refused unless the question names one, and stay in the cited evidence | Unit: `tests/unit/chat-compatibility.test.ts` (genuine conflicts; exceptions, units, headings, amendments and multiple registrations are not conflicts). Fixture DB: eight Mallowleaf Events GSTINs all retrieved | B | Met, locally | Only near-identical statements are recognised as comparable; differently worded disagreements are shown as evidence, not labelled. Not yet deployed |
| Structured questions answered without a model | `deterministicSelection` before the model, through the same checks ([LLD](../../LLD/README.md#answers-from-facts)) | Unit: `chat-deterministic.test.ts` (missing key, quota, busy, timeout); Benchmark: 6/37 answered, 0 wrong; Capacity: 2/2 | B | Met | One value of one named document only |
| Reuse with key, scope, limit and invalidation | `private.search_cache`: firm, workspace, document, normalised question, ranking version, snapshot; 15 minutes; 200 per workspace | Live chat Q2 reused in 83 ms; Phase 4 smoke: publish moved the index and withheld stale history; Phase 6 local test: other-case question reused retrieval | F | Met | Answers are reused only when every document in scope is Ready |
| Open the original evidence | Citation link to the inspector at the cited page and region, pinned to its generation | Phase 4 smoke: opened p. 13 with §13.2 highlighted; old link shows "Citation superseded" | C | Met | |

## 5. Deployment, tests, HLD/LLD (20%)

| Requirement | Where | Status | Limitation |
|---|---|---|---|
| Live demo | https://practice-desk-sable.vercel.app, `/api/health` ok | Met | Free plans pause an unused database after a week |
| Repository and commit SHA | Development repository private on GitHub, main `5c447ba` deployed. A sanitized submission candidate is prepared locally from that tree, not published | Pending owner | The owner publishes the submission repository and records its commit; the development repository stays private |
| HLD and LLD folders | [HLD](../../HLD/README.md), [LLD](../../LLD/README.md) | Met | |
| Tests and evaluation | [Evaluation](evaluation.md), CI on every push | Met | Queue tests need a database no worker uses, so they run only in CI |
| Tool disclosure, no credentials committed | [README](../../README.md#built-with); [preflight](../reports/phase-6-submission-preparation.md#security-preflight) | Met | |

## Gaps

**Missing functionality** (none blocks the brief):
- Members and documents cannot be removed, and ownership cannot be transferred.
- PDF form fields are read only as page text (text and choice values); ticked boxes and notes go to the model as pictures.
- No semantic (embedding) search. Measured and deferred: [benchmark](../../evaluation/retrieval/README.md#decisions).

**Missing evidence** (the feature exists; this setting was not shown):
- Measured overlap between questions and processing on production. The owner's production run of
  `scripts/verify-release.mjs --model` passed 29/30 (accounts 8/8, concurrency 14/14, real-model questions 7/8, the
  miss a refused answer), but it predates the overlap step. The overlap was observed locally with real Gemini; see
  the [Phase 7 report](../reports/phase-7-competitive-hardening.md#query-and-processing-overlap-measured).
- The model-unavailable fallback was not seen live for chat. It is covered by unit tests, and the reader's 503
  handling was seen live.
- A full 50-PDF workspace on production. It was run through the browser on the local stack (capacity run), with the
  model blocked, to keep the free quota for reviewers.
