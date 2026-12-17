# Evaluation

What was checked, how, and what it does not prove. Each measure has its own denominator. The counts below are
separate measures of overlapping material; they are **not** added together.

## Kinds of evidence

| Kind | What runs | Model | Where |
|---|---|---|---|
| **Saved-OCR replay** | `npm run eval`: the production reader, extraction and checks on all 15 fixtures | Gemini answers saved from earlier live calls (`evaluation/answers/`, 7 files), replayed | Local, no network |
| **Live OCR** | `npm run eval:live`: uploads every fixture to production through its API, processed by its worker, read back from the JSON export | Real `gemini-3.5-flash-lite` calls (7) | Production, 2026-12-17 |
| **Deterministic answer tests** | `tests/unit/chat-*.test.ts`, including the fixture suite on a throwaway PostgreSQL with every migration, the real publish function and ranking SQL | Fixed model replies, so the server's checks are what is tested | Local |
| **Real Gemini answers** | Six chat requests from a local production build against the hosted database | Real model, free tier | Hosted DB, Phase 4 |
| **Local browser tests** | Playwright on a production build against a disposable local Supabase stack | Replayed OCR, stub chat model | Local, Phases 5–6 |
| **Hosted database tests** | `npm run test:integration` with real signed-in sessions; CI runs every test on a throwaway stack | None | CI on every push; once against production (Phase 4) |
| **Production HTTP/browser** | Health, status codes, headers, public pages at 1440 and 390 px | None | Production, Phase 5 |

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
| 11 | Juniper suppliers | "Which suppliers issued invoices to Juniper Transit?" | Northforge, Cedarline, Dockstep, each from its own invoice | First attempt **withheld**: the plural "suppliers" did not ask for the seller role, so nothing wrong was shown, but there was no answer. Fixed in `61cf9ed`; re-asked: all three plus Cedarline's GSTIN | Pass after fix | Real Gemini answers (Q4, Q5); regression in the deterministic suite | Other phrasings may still rank the wrong facts |
| 12 | No invented answers | Unrelated questions | No answer from nothing | Cedar "favourite constellation": no evidence → "Not found". Juniper "Wi-Fi password" (timber scan only): model chose nothing → "could not verify", passages shown | Pass | Deterministic answer tests; Real Gemini answers (Q6) | A model that declines is labelled "could not verify", not "not found", since a decline does not prove absence |
| 13 | Answer reuse | Q1 again in other case and spacing | Retrieval and answer reused, no model call | 83 ms, no model call. Phase 6 local: reused retrieval; answer regenerated because the client then held a failed file | Pass | Real Gemini answers (Q2); local browser | Answers are reused only while every document in scope is Ready; 15 minutes |
| 14 | Atomic publication and stale workers | Workers losing leases, pages missing, a re-read | Nothing half-written visible; a lost lease writes nothing; old citations superseded | Pass in CI; "Read again" moved the index from 3 to 4, earlier answers withheld, old citation shows "Citation superseded" | Pass | Hosted database tests (`jobs.test.ts`, CI only); Phase 4 smoke | Queue tests need a database no worker uses, so they run only in CI |
| 15 | Tenant isolation | Other firm's owner; unassigned accountant; client user; forged requests | 404 for anything out of reach, 403 for wrong role, no data | Pass: every route and the Data API refuse; 85 passed, 0 failed against production | Pass | Hosted database tests (CI every push; production in Phase 4); local browser | A copied access token can read its own rows for up to an hour after sign-out |
| 16 | Concurrency and recovery | Upload a scan while asking; other firm asks and uploads a damaged file meanwhile; re-upload the same bytes | Ready documents answer; processing counted, not searched; new document searchable once Ready; one document for the same bytes | All held: question during processing searched 6 Ready documents and reported 1 processing; after Ready the scan was in the evidence; duplicate gave "Already here…" and 1 row; firm B answered while firm A processed | Pass | Local browser, Phase 6 (2 runs, 8/10 assertions; both failures are designed safeguards, explained in the [report](../reports/phase-6-submission-preparation.md#focused-concurrency-test)) | Replayed OCR and a stub chat model; not repeated on production |
| 17 | Question fits the source | A general deadline that a specific clause overrides; an invoice-dispute interval for a shipment claim; another party's GSTIN; a supplier name for a bank-account question; a buyer name for a revenue question; a correct "does not waive" rule | Each wrong pairing withheld with evidence shown and nothing cached; the negative rule cited | All as expected on synthetic regressions, and on a scratch replay of the experiment's cases over the fixture corpus (17/17, not committed) | Pass, locally | `tests/unit/chat-compatibility.test.ts`; the 11 earlier grounding regressions still pass | Narrow sentence-shape rules, not an entailment engine; not deployed |
| 18 | Conflicting sources | Two near-identical statements with different values; exceptions, other units, other headings, amendments and several GSTINs as controls | `conflict` with both statements cited; controls not conflicts | As expected | Pass, locally | `tests/unit/chat-compatibility.test.ts` | Only near-identical statements are compared; not deployed |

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

Capacity beyond this is estimated in the [HLD](../../HLD/README.md#scale), not measured.

## Honest limitation

The answer checks are rules, not understanding. The model only chooses sources, and the server shows them in the
source's own words after checking numbers, dates, units, negation and before/after. That prevents misquoting, but
it does not prove that a sentence answers the question. Search matches words (BM25 on English stems), so a
question that shares no words with its answer can miss (check 11 was one such case).

## Next improvement

Add embedding search beside BM25 for questions phrased unlike their answer, and a held-out set of paraphrased
questions with expected citations, so retrieval is measured with its own denominator rather than by examples.
