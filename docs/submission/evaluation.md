# Evaluation

What was checked, how, and what it does not prove. Each measure has its own denominator. The counts below are
separate measures of overlapping material; they are **not** added together.

## Kinds of evidence

| Kind | What runs | Model | Where |
|---|---|---|---|
| **Saved-OCR replay** | `npm run eval`: the production reader, extraction and checks on all 15 fixtures | Gemini answers saved from earlier live calls (7 files, kept outside the public repository), replayed | Local, no network |
| **Live OCR** | `npm run eval:live`: uploads every fixture to production through its API, processed by its worker, read back from the JSON export | Real `gemini-3.5-flash-lite` calls (7) | Production, 2026-12-17 |
| **Deterministic answer tests** | `tests/unit/chat-*.test.ts`, including the fixture suite on a throwaway PostgreSQL with every migration, the real publish function and ranking SQL | Fixed model replies, so the server's checks are what is tested | Local |
| **Real Gemini answers** | Six chat requests from a local production build against the hosted database | Real model, free tier | Hosted DB, Phase 4 |
| **Local browser tests** | Playwright on a production build against a disposable local Supabase stack | Replayed OCR, stub chat model | Local, Phases 5–6 |
| **Hosted database tests** | `npm run test:integration` with real signed-in sessions; CI runs every test on a throwaway stack | None | CI on every push; once against production (Phase 4) |
| **Production HTTP/browser** | Health, status codes, headers, public pages at 1440 and 390 px | None | Production, Phase 5; health and build id again in Phase 7 |
| **Unfamiliar documents** (Phase 7) | `npm run eval:unfamiliar`: 7 original synthetic documents in new layouts through the same reader and scorer | One saved Gemini answer for the scan, replayed | Local, no network |
| **Held-out extraction** (final hardening) | `npm run eval:heldout`: 4 synthetic documents written before the spatial reading change and not used to tune it | None | Local, no network |
| **Retrieval benchmark** (Phase 7) | `npm run eval:retrieval`: 46 questions in tuning and two held-out sets, against the real ranking SQL, evidence assembly and answer checks | None; an *oracle* selection tests the checks | Local disposable stack |
| **Capacity run** (Phase 7) | `evaluation/capacity/`: 50 unique synthetic PDFs into one client through the real upload screen | Model calls blocked | Local disposable stack |
| **Release check** (Phase 7) | `scripts/verify-release.mjs`: the five accounts, the 14 concurrency steps and the measured overlap in new disposable practices, and with `--model` (or only, `--model-only`) the real-model questions, each part checked with its citation | Real model in production | Production, owner's runs: 29/30, then 31/36 with all 6 overlap checks observed; the 5 misses were the app's per-minute model safeguard, fixed in the script by pacing and `--model-only`. Model-only: 15/18 (two Gemini 503s and a misread invoice number), then **18/19** on the final build `1a0dfcaa29e1`; the one miss is a correct refusal of a misread number. See the [Phase 7 report](../reports/phase-7-competitive-hardening.md#production-release-checks) |

## Checks

| # | Check | Input | Expected | Actual | Result | Evidence | Limitation |
|---|---|---|---|---|---|---|---|
| 1 | Fixture outcomes | 15 fixture files | 14 Ready with the right type, the damaged PDF refused as `pdf_damaged` | 15/15; type 14/14 | Pass | Saved-OCR replay and Live OCR ([offline](../../evaluation/results/offline.md), [live](../../evaluation/results/live.md)) | |
| 2 | Header fields | 69 values a person reads on 10 documents | Exact after normalising spaces and money | 69/69 | Pass | Replay and Live OCR | Only the fields listed in `evaluation/expected.ts` |
| 3 | Rows found | 318 expected table rows | Exact row count per invoice or register; extra rows count against it | 318/318 | Pass | Saved-OCR replay, corrected scorer. Live OCR 318/318 under the earlier scorer, which did not penalise extra rows | Counts rows, not their content (see 4 and 5) |
| 4 | Table cells | 502 cells, selected rows of each invoice plus every row of both timber pages, the receiving log and register samples | Each value under the right column heading; page tables and multi-page invoice rows on their printed page; a row not found fails all its cells | 502/502 | Pass | Saved-OCR replay, corrected scorer. The live run used an earlier, smaller cell set and the earlier scorer: 446/446 | **Not** a measure of overall extraction or transcription accuracy: only these cells were checked |
| 5 | GST register | All 173 rows of the 7-page register, every cell, truth read independently by `register-truth.mjs` | Every row exact | 173/173 | Pass | Saved-OCR replay (digital PDF, no model) | One document |
| 6 | Handwriting | 9 handwritten notes across 7 files | Read as written, or reported unreadable when a person cannot read it either | 8/9 | Partial | Replay and Live OCR: both 8/9, each misreading "hold for review" on the flat timber photo differently | Model readings vary between calls; every handwritten value is flagged for review |
| 7 | Totals and discrepancies | 9 invoices; timber scan CT-205, scanned invoice QP-2026-031 | Rows add to the printed net; mismatches reported with the difference | 9/9 add up; `total_mismatch` 75.00 and 10.00 raised; 14/14 expected warnings, 0 unexpected review warnings | Pass | Replay and Live OCR | False alarms counted only by warning code |
| 8 | Damaged file | `corrupted_invoice_expected_failure.pdf` | Failed at extraction, reason shown, nothing else held up | `pdf_damaged`, stage extraction; other jobs finished | Pass | Live OCR; hosted database tests ("a damaged file fails with a reason and does not hold up a good one"); local browser, Phase 6 | |
| 9 | Long agreement clause | Cedar: deadline for a late cold-chain delivery | §13.2, page 13: 14 calendar days after the scheduled delivery date, overriding Section 01 | Answered in the source's words, cited to p. 13; citation opened §13.2 highlighted. Deterministic: §13.2 ranked 1st–2nd for 3 paraphrases and 1st for the clause lookup | Pass | Real Gemini answers (Q1, 3.7 s); deterministic answer tests | Word matching; a phrasing sharing no words can miss |
| 10 | Manufacturer registration | Meridian: supplier, manufacturer and the manufacturer's GSTIN | Rivetlane (seller), Arcbeam (manufacturer), `05DEMOX0105A1ZX` from the separate registration | As expected, both documents cited | Pass | Real Gemini answers (Q3, 5.3 s); deterministic answer tests | Documents are linked only by an exactly matching printed name |
| 11 | Juniper suppliers | "Which suppliers issued invoices to Juniper Transit?" | Northforge, Cedarline, Dockstep, each from its own invoice | First attempt **withheld**: the plural "suppliers" did not ask for the seller role, so nothing wrong was shown, but there was no answer. Fixed in `e22124b`; re-asked: all three plus Cedarline's GSTIN | Pass after fix | Real Gemini answers (Q4, Q5); regression in the deterministic suite | Other phrasings may still rank the wrong facts |
| 12 | No invented answers | Unrelated questions | No answer from nothing | Cedar "favourite constellation": no evidence → "Not found". Juniper "Wi-Fi password" (timber scan only): model chose nothing → "could not verify", passages shown | Pass | Deterministic answer tests; Real Gemini answers (Q6) | A model that declines is labelled "could not verify", not "not found", since a decline does not prove absence |
| 13 | Answer reuse | Q1 again in other case and spacing | Retrieval and answer reused, no model call | 83 ms, no model call. Phase 6 local: reused retrieval; answer regenerated because the client then held a failed file | Pass | Real Gemini answers (Q2); local browser | Answers are reused only while every document in scope is Ready; 15 minutes |
| 14 | Atomic publication and stale workers | Workers losing leases, pages missing, a re-read | Nothing half-written visible; a lost lease writes nothing; old citations superseded | Pass in CI; "Read again" moved the index from 3 to 4, earlier answers withheld, old citation shows "Citation superseded" | Pass | Hosted database tests (`jobs.test.ts`, CI only); Phase 4 smoke | Queue tests need a database no worker uses, so they run only in CI |
| 15 | Tenant isolation | Other firm's owner; unassigned accountant; client user; forged requests | 404 for anything out of reach, 403 for wrong role, no data | Pass: every route and the Data API refuse; 85 passed, 0 failed against production | Pass | Hosted database tests (CI every push; production in Phase 4); local browser | A copied access token can read its own rows for up to an hour after sign-out |
| 16 | Concurrency and recovery | Upload a scan while asking; other firm asks and uploads a damaged file meanwhile; re-upload the same bytes | Ready documents answer; processing counted, not searched; new document searchable once Ready; one document for the same bytes | All held: question during processing searched 6 Ready documents and reported 1 processing; after Ready the scan was in the evidence; duplicate gave "Already here…" and 1 row; firm B answered while firm A processed | Pass | Local browser, Phase 6 (2 runs, 8/10 assertions; both failures are designed safeguards, explained in the [report](../reports/phase-6-submission-preparation.md#focused-concurrency-test)) | Replayed OCR and a stub chat model; production results are in 25 |
| 17 | Question fits the source | A general deadline that a specific clause overrides; an invoice-dispute interval for a shipment claim; another party's GSTIN; a supplier name for a bank-account question; a buyer name for a revenue question; a correct "does not waive" rule | Each wrong pairing withheld with evidence shown and nothing cached; the negative rule cited | All as expected on synthetic regressions, and on a scratch replay of the experiment's cases over the fixture corpus (17/17, not committed) | Pass, locally | `tests/unit/chat-compatibility.test.ts`; the 11 earlier grounding regressions still pass | Narrow sentence-shape rules, not an entailment engine; deployed in Phase 7 |
| 18 | Conflicting sources | Two near-identical statements with different values; exceptions, other units, other headings, amendments and several GSTINs as controls | `conflict` with both statements cited; controls not conflicts | As expected | Pass, locally | `tests/unit/chat-compatibility.test.ts`; synthetic policy copies in the retrieval benchmark (B24) | Only near-identical statements are compared; deployed in Phase 7 |
| 19 | Unfamiliar layouts | 6 digital synthetic documents and 1 degraded scan, ground truth from the generator's printed values | Fields, rows and cells as printed; every fact and passage on the page it cites | First contact (blind): fields 21/32, rows 41/42, cells 25/25, register 34/34, snippets 9/9. After general fixes: fields 26/32. After the same-row label/value change (current set of 41 fields): 40/41, rows 46/46, the certificate 4/4. Held-out set: fields 12/25 at first contact, 20/25 after, with no wrong values. Scan, first contact: fields 7/9, rows 4/4, cells 16/16, handwriting 2/2, warnings 3/3 incl. the 200.00 total mismatch | Partial | [unfamiliar](../../evaluation/unfamiliar/README.md) | Same author wrote documents, truth and code; side-by-side party panels are still not read (held-out h4) |
| 20 | Retrieval and answer checks | 27 held-out and 10 later held-out questions, 9 tuning | Gold evidence ranked; correct selections accepted; wrong ones refused | Held-out: recall@1 13/22, recall@8 21/22, MRR 0.71; correct selection accepted 15/22; **wrong selection accepted 0/5** (2/5 before the Phase 7 fixes); held-out 2: recall@8 7/7, wrong accepted 0/3 | Pass for safety; partial for coverage | [benchmark](../../evaluation/retrieval/README.md) | Small, synthetic; oracle acceptance is what the checks allow, not what a model chooses |
| 21 | Answers from facts | Single structured values of a named document | Answered without a model, through the same checks; never 0 for a missing value; never a subtotal | Benchmark: 6/37 answerable answered this way, 0 wrong out of 46; capacity run: both structured questions answered from facts (128–183 ms); unit tests for missing key, quota, busy and timeout | Pass | `tests/unit/chat-deterministic.test.ts`; benchmark; capacity run | Narrow by design |
| 22 | Processing health | Owner, admin, accountant, client, another practice, forged ids | Managers only, this practice only, counts only | 200/200/403/403/404; forged practice or actor 404; counts equal the practice's own documents; no ids, names or file names | Pass | `tests/integration/database.test.ts`, `app.test.ts` (local stack and CI) | No service-wide view or alerting |
| 23 | 50 documents in one client | 50 unique PDFs, then a 51st | All Ready; 51st refused; questions still find the right invoice | 50/50 Ready in 21.7 s; 51st not stored; 4/4 questions ranked the named invoice first | Pass, locally | [capacity](../../evaluation/capacity/README.md) | Local digital PDFs, model blocked; not a production load test. Found the ranking gap fixed by `20261219020000` |

| 24 | Accounts and isolation on production | Five demo accounts, two practices | Each role sees only its clients; 403 for a wrong role, 404 for anything out of reach | 8/8 in each of the four owner runs, the last on the final build | Pass | Release check, production | Run by the owner, who holds the logins |
| 25 | Concurrency on production | The 14 steps in new disposable practices; overlap measured by server times | Ready documents answer while a scan is processed; unpublished text never used; practices independent | 14/14 in both full runs (`9b39f152f09a`, `5c447ba278eb`); overlap 6/6 (`5c447ba278eb`) | Pass | Release check, production | Not repeated on the final build, whose later changes do not touch uploads, the queue or access |
| 26 | Real answers on production, final build | 9 checks, each part with its file and page | Every requested part cited; unsupported refused; repeat reused | 8/9. Cedar twice (p. 13), Juniper, Meridian (seller, manufacturer, GSTIN), unsupported refused, scan's note and total on the opened document, citation, reuse in 299 ms. Missed: the scan asked about by number | Partial | Release check, production (`1a0dfcaa29e1`) | The scan's number `PCS-7714` was read as `POS-7714`, so the app refused to tie that document to the question. The refusal is intended; the misreading is the limitation |

## Measured performance

Measured on this prototype, on free plans:

| What | Value | Source |
|---|---|---|
| Upload to Ready, digital PDFs | 1.7–22.1 s | Live OCR, includes waiting in the queue behind other fixtures |
| Upload to Ready, scans with a model call | 8.4–35.1 s | Live OCR |
| Whole fixture set, 15 files, uploaded together | 298.8 s | Live OCR, at most 2 jobs at once and 1 per practice |
| Reading all 15 fixtures with no network | 4.0 s | Saved-OCR replay |
| Ranking query for one question | 88–109 ms | Deterministic fixture suite on PostgreSQL 17 |
| Answer with a model call | 3.7–5.3 s | Real Gemini answers |
| Reused answer | 83 ms | Real Gemini answers |
| Ranking query, 9-document synthetic client | median 20 ms | Retrieval benchmark, local stack (Phase 7) |
| 50 PDFs uploaded in three selections, to all Ready | 21.7 s | Capacity run, local stack (Phase 7) |
| Answer from facts, no model call | 128–183 ms | Capacity run, local stack (Phase 7) |

Capacity beyond this is estimated in the [HLD](../../HLD/README.md#scale), not measured.

## Honest limitation

The answer checks are rules, not understanding. The model only chooses sources, and the server shows them in the
source's own words after checking numbers, dates, units, negation and before/after. That prevents misquoting, but
it does not prove that a sentence answers the question. Search matches words (BM25 on English stems), so a
question that shares no words with its answer can miss (check 11 was one such case).

## Next improvement

Retrieval now has its own held-out benchmark (check 20). The one held-out question it misses shares no words with
its answer. Hybrid BM25 and embedding search, already measured in the retrieval experiment, is the next step.
It should be adopted only if a larger held-out set shows a gain without more false acceptance.
