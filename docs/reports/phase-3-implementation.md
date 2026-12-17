# Phase 3: document reading, extraction and the inspector

## Version

| | |
|---|---|
| Code | `d35a2d6` deployed; `a6fccd3` adds test and doc fixes only (no app code) |
| Deployment | `dpl_G8X6ysyzy3pBdyUmYsSMSZdnzAD4`, https://practice-desk-sable.vercel.app, region `bom1` |
| Database | Supabase `uklwdmjdqydhudikczws`; migrations `20261218010000_extraction`, `20261218020000_model_calls`, `20261218030000_chat_calls` applied forward |
| Model | `gemini-3.5-flash-lite`, Google AI Studio free tier, key in Vercel only (sensitive) |
| Handoff for search and chat | [docs/handoffs/retrieval-contract.md](../handoffs/retrieval-contract.md), checkpoint `261207f` + `325aa94` |

## Phase 2 review items

| Item | What changed | Evidence |
|---|---|---|
| F1 output limits | Each page, passage, fact and extraction is charged an estimated size before it is written: 256 KiB and 2,000 lines a page, 8 MiB a document, 32 MiB a firm, 150 MiB in total. Refusals are permanent (`output_too_large`, `firm_output_full`, `app_output_full`) and free what they reserved. | Scratch database: 43/43 checks, including the document limit hit after 42 large pages and a global-limit race (1 ok, 1 refused). Estimate vs actual measured, see [LLD](../../LLD/README.md#limits). |
| F2 stable finalize outcome | A finalize that loses a race to another finalize of the same upload returns that call's stored outcome instead of an error. | `src/lib/uploads/service.ts` `settled()`; uploads integration tests. |
| F3 lock order | Cleanup and finalize take locks in one order. | 150 parallel cleanup/finalize races on the scratch database: no deadlock, no live file left queued. |
| F4 regression tests | Unit tests for the worker, extraction, layouts, tracing and the model adapter; integration tests for generations, retries, export and page images. | Counts below. |
| F5 file tracing | Every route that imports the worker or the page drawer lists the PDF.js and canvas files it needs. | `tests/unit/tracing.test.ts`; page images drawn on Vercel for all 14 readable fixtures. |
| F6 retention | Finished uploads are forgotten after 7 days; a failed document keeps its finished pages 7 days for Retry. Daily `pg_cron` job `trim-finished`. | Scratch database check `trim_finished`. |
| F7 damaged vs transient | PDF.js parse errors are permanent `pdf_damaged`; anything else from the reader is transient `reader_failed`. | The corrupted fixture fails as `pdf_damaged` offline and live. |

## Schemas and versions

- **Page content** (`PAGE_VERSION` 2, `src/lib/processing/contract.ts`): lines with box, `approx`, `hand`,
  `illegible`; blocks (title, heading, text, table, note); tables with columns and rows that point at lines.
  Boxes are `[x, y, width, height]` as fractions of the page as displayed. Version 1 pages from Phase 2 are
  upgraded on read (`upgradeContent`) and reported as outdated in the inspector; `claim_job(p_page_version)`
  never resumes from an older page version.
- **Extraction** (version 1, `src/lib/extraction/schema.ts`): type, parties, invoice (number, dates, currency,
  original invoice, items, totals), registration, register, sections, annotations, warnings. Every value has a
  `source`: document, 1-based page, line range, box, `approx`.
- **Generations.** Each claim writes under a new generation; readers see only the published one. `index_version`
  goes up by exactly one per publish (scratch check).

## How pages are read

Digital text is placed into lines, blocks and tables from coordinates (`layout.ts`); columns come from shared
word gaps, wrapped cells stay with their row, a table continues across a page even without headings. Pictures,
scans, photos and pages with unreliable or hidden text are drawn at up to 2,200 px and read by Gemini, whose
answer is checked against a JSON schema and never completed. Mixed pages keep their digital text and read
only the picture areas that hold ink. Details: [LLD, Reading pages](../../LLD/README.md#reading-pages).

Two synthetic layouts not modelled on the fixtures are unit-tested (`tests/layouts.ts`): a USD studio invoice
with right-aligned numbers, wrapped descriptions and a headerless continuation page, and a EUR works invoice
with three party boxes side by side, centred ruled columns, empty cells, a stated zero, a wrong row and an
ambiguous date. Writing them found four real gaps, all fixed: the headerless continuation, "Item" taken as the
description, "Net" not recognised, and a table heading taken as the seller.

## OCR, orientation and quota

- One call per picture, `maxOutputTokens` 16,384, 40 s timeout, started only if 43 s remain.
- Orientation: EXIF turn, then an ink projection guess, then at most one more call if the model says the
  page is still turned, kept only if the model then agrees (`orientation_unsure` otherwise). The rotated JPEG
  came out at 90° with all 112 checked cells right, offline and live.
- Budget, enforced in the database before every call: 10 a minute, 300 a day of which 120 are kept for chat,
  90 per firm a day, 4 per page per document a day plus 2. The provider's own free limits for this key are
  15 a minute and 500 a day (from the AI Studio screen the user shared).
- Live calls today: 12 recorded, 10 ok and 2 HTTP 503 from Gemini, which deferred their jobs as designed. The
  final run used 7, all ok. No 429 occurred.

## Financial validation

Decimal arithmetic only (BigInt units and scale). Row: quantity × price − discount against the amount, allowing
half a unit of the price's last digit per item. Each page subtotal against its own rows. Net against all rows.
Total against net + taxes + charges − discounts; a whole-unit rounding is information, not a warning. Register
rows: taxable + tax against gross, and the stated row count. Each warning carries printed value, calculated
value, difference, and links to both places.

| Fixture | Expected | Observed (live) |
|---|---|---|
| Timber scan CT-205 | 232,036.00 + 41,766.48 ≠ printed 273,877.48, out by 75.00 | `total_mismatch`, difference 75.00 |
| Scanned invoice QP-2026-031 | rows add to 3,240.00, printed 3,250.00 | `total_mismatch`, difference 10.00 |
| Credit note CN-RM-071 | −1,782.00 / −320.76 / −2,102.76, original RM-071 | all four values, no false warning |
| Register, 173 rows | every row adds up | 173/173 rows, no warning |

## Evidence

Every field, item, register row and note becomes a fact sentence citing page and lines; passages follow headings
and carry the section path; table passages repeat their column headings. The inspector links each value,
warning and passage to its page with the place outlined (dashed when approximate).

## Fixture results

Expected values were read from the documents by hand and are kept only in `evaluation/expected.ts`. Full tables:
[offline](../../evaluation/results/offline.md) and [live](../../evaluation/results/live.md).

| | Offline, saved model answers | Live on production |
|---|---|---|
| Correct outcome (14 Ready, corrupted file refused as `pdf_damaged`) | 15/15 | 15/15 |
| Document type | 14/14 | 14/14 |
| Fields | 69/69 | 69/69 |
| Rows found | 318/318 | 318/318 |
| Row amounts add up to the printed net | 9/9 | 9/9 |
| Table cells checked | 446/446 | 446/446 |
| Transcription snippets present | 29/29 | 29/29 |
| Handwritten notes as written | 8/9 | 8/9 |
| Expected warnings shown | 14/14 | 14/14 |
| Unexpected review warnings | 0 | 0 |
| Model calls | 0 live (7 saved answers) | 7 |
| Time | 3.2 s total | 1.7–35.1 s per file from upload to Ready, queue included |

**What these numbers do not say.** 100% of checked cells is not 100% transcription accuracy:

- On digital PDFs only selected rows are compared cell by cell. Every row's amount is covered through the sum
  against the printed net.
- A line the model adds that matches nothing expected is not counted, so hallucinations are only caught where
  they change a checked value.
- Handwriting has 9 cases in total.
- The offline run replays one saved answer per picture and shows nothing about call-to-call variance.

**The miss.** The handwritten note on the timber PNG says "Recheck freight - hold for review". The saved answer
reads "hold for pages view" and this live run "hold for gos view". The rotated photo of the same page and the
timber scan PDF read it correctly.
All of these are marked handwriting for review and are never trusted silently.

The live "Seconds" for the corrupted file (61.2) is when the poller reached it, not when it failed.

## Retries, timing and resources

Worker: no new job after 90 s, one page at most 95 s, everything stops at 160 s, Vercel at 170 s, lease 180 s.
Running out of time yields without using an attempt. Offline, the slowest page took about 1.5 s and the
process stayed under 310 MB resident. Live, the whole scored run, from the first upload to the last
file finished and checked, took 113.5 s.

## Tests

| Command | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 128 passed, 0 failed (9 files) |
| `npm run build` | succeeded |
| `npm run eval` (offline) | 1 passed: 15/15 fixtures |
| `npm run eval:live` on production | 1 passed: 15/15 fixtures; test data deleted afterwards |
| `npm run test:integration`, uploads file only, local build against the hosted database | 24 passed, 1 failed (the export, see below), 1 skipped; the failed test passed when rerun alone after the fix |
| CI run `49982053217` on `a6fccd3`: full integration including `jobs.test.ts`, on a throwaway local stack | 102 passed, 0 failed, 5 skipped (the scheduler tests, which need `APP_URL`); unit 128 passed |

Bugs found by these runs and fixed:

- The JSON export streamed its pages after the response began, where request cookies can no longer be read, so
  it broke off. CI logged `cookies was called outside a request scope`. It now makes its database client inside
  the request.
- Two queue tests named a column wrongly.
- One production finalize got a 503 from Supabase Storage. Four write-then-read probes straight afterwards all
  succeeded; the person sees "try again", and finalize is safe to repeat.

## Security

- Unchanged from Phase 2: reads under row-level security, writes only through named `security definer`
  functions that `service_role` alone may execute, 404 for anything out of reach.
- New tables `extractions` and `facts` grant only `select`, filtered by `private.i_can_read_output`. Integration
  tests: a stranger gets 404 on export and page image across 8 routes and sees no rows in either table. The 21
  worker and model functions refuse signed-in users.
- Page images are drawn per request, never stored, and cached privately (`private, max-age=300`, `Vary: Cookie`).
  The export is `private, no-store`.
- The highlight is an SVG rectangle, because inline styles stay blocked by the nonce policy. Document text is
  rendered only as text.
- The Gemini key is only in Vercel (sensitive) and `.env.local`. It is sent in a header, never in an address,
  which a unit test checks. The prompt treats the page as material to copy, and nothing in an answer is executed.
- The model budget is counted in the database before each call, so parallel workers cannot exceed it: 30
  parallel callers against a limit of 10 gave exactly 10.

## Limitations

- Handwriting readings vary between calls (see above). Model boxes are approximate. Passages have page and
  line range but no box.
- No manual correction of values. Filled-in form fields are not read.
- The free quota bounds scans to roughly 180 model calls a day for documents.
- One 503 from storage during finalize, cause unknown, not reproduced.

## Phase 4

Search, grounded answers, answer caching and chat are being built separately against
[the retrieval contract](../handoffs/retrieval-contract.md): published generation and Ready semantics,
`index_version` for caching, `reserve_chat_call` for the shared model budget, and inspector links as citations.
