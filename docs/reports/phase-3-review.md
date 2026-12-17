# Phase 3 review: reading and extraction

**Verdict: PASS WITH NON-BLOCKING FINDINGS.** I found no P0 or P1 problems. There are no release blockers.

Reviewed on 17 Dec 2026. This review only checks the code. I changed no product code. I used no hosted Supabase,
production setting, deployment or live model call.

## What was reviewed

| | |
|---|---|
| Repository HEAD | `e94591a` on `main`, clean working tree |
| Application code reviewed | `d35a2d6`. After it, `a6fccd3` changed only docs and `tests/integration/jobs.test.ts`. `713f69c` and `e94591a` changed only docs and evaluation results. |
| Phase 3 code | `efcf206` to `d35a2d6`: 3 migrations, `src/lib/extraction/*`, `src/lib/processing/*`, `src/lib/documents/*`, the export and page-image routes, the inspector |
| Phase 4 branch | `codex/retrieval-chat` at `8be2035`. I read it only through `git show` and `git diff`. I didn't touch its worktree. |

## Tests I ran

| Check | How | Result |
|---|---|---|
| Fixture evaluation | A copy of `evaluation/offline.test.ts` run from the scratchpad on the saved model answers. It also wrote out each extraction in full. | Same totals as the report: 15/15 outcomes, 69/69 fields, 318/318 rows, 9/9 sums, 446/446 cells, 29/29 snippets, 8/9 handwriting, 14/14 warnings, 0 false alarms, 7 saved calls |
| Representative documents | I opened six documents in their original form, either rendered pages or the image files, and compared them with the extraction by eye | Every row, party, total and note matches (details below) |
| GST register, all 173 rows | My own grouping of the PDF text by line, compared cell by cell | 173/173 identical. No row where taxable + tax ≠ gross. 21 credit rows stay negative. |
| Source references | A script that checks every source the extraction gives, 471 in all: the page and line exist, the line contains the value, and the box overlaps the line | 470 match. The one exception is a date stored as 2026-04-01 whose line reads "01 April 2026", which is correct. |
| Database security and worker behaviour | `p3db.mjs` on a local Postgres 17 with all migrations applied. The real compiled worker and store ran against it. | 48/48 checks pass (listed below) |
| Typecheck, lint, unit tests | `npm run typecheck`, `npm run lint`, `npm test` | All pass. Unit tests: 128/128 in 9 files. |

Not run: the hosted integration suites, `eval:live`, the CI run and the deployed site. The review order ruled
these out. I didn't re-check the report's hosted results: the CI run, the live 15/15 and the deployed
headers.

## Results

### Fixture accuracy

The reported numbers come out the same when re-run. I also checked the places the scorer doesn't (see N2):

- **Steel tax invoice, digital, 2 pages.**
  - All 30 rows match.
  - The page-1 subtotal of 55,613.00 equals its 16 rows.
  - Net 95,260.00, tax 17,146.80, total 112,406.80.
  - The line "PO / Original invoice" did not become an original invoice.
  - The manufacturer is recorded as printed.
- **Dense GST register.**
  - 173 rows, with 173 stated on the document.
  - The column roles are correct.
  - Sections B2B, CREDIT, AMEND and B2C are kept.
  - There are no warnings.
- **Timber scan, 2 pages, read by the model.**
  - All 24 rows match, including the 8 page-2 rows the scorer skips.
  - Net 232,036.00 plus tax 41,766.48 gives 273,802.48. The printed total is 273,877.48. A review warning shows
    a difference of 75.00 and links to the three summary lines.
  - The page subtotal 139,876.00 is labelled "page 1 only".
- **Rotated JPEG.**
  - It is really turned 90°. It is read upright, and all 16 rows are correct.
  - Being page 1 of 2, it correctly warns "No total was found".
- **Cedar receiving log.** All 14 handwritten rows are correct, in the right columns. Every line is marked as
  handwritten with an estimated box. The struck-out mark is stored as `[illegible]`, with no text and a review
  warning.
- **Manufacturer registration.**
  - Legal name, trade name, GSTIN, status, effective date and constitution are all correct.
  - The role is registrant.
  - The note "Manufacturer copy - not the seller" carries a review warning.
- **₹10 scan.** The rows add up to 3,240.00 and the printed total is 3,250.00. A review warning shows the
  difference of 10.00. "Recheck freight" and an unreadable scribble each carry a review warning.
- **Credit note CN-RM-071.** Its original invoice is RM-071. The amounts in all 12 rows are negative, and so are
  the totals: −1,782.00, −320.76 and −2,102.76. No false warning.
- **Missing vs zero.**
  - Discounts that aren't printed are `null`, not `"0"`.
  - The checks skip a missing number instead of using 0 (`src/lib/extraction/checks.ts:81`, `:85`, `:88`).
  - The fixtures contain no printed zero. That case is covered only by the synthetic EUR layout in `tests/layouts.ts`.
- **Invented values.**
  - No GSTIN or total is made up. GSTINs that aren't printed are `null`.
  - "DEMO-BUYER-CT-205" is kept as printed, with an info note about its format.

### Uncertainty is visible

- The transcription panel says when a page was "Read from a picture by a model". It marks handwritten lines
  "(added by hand)" and unreadable ones "Could not be read" (`src/components/inspector/transcription.tsx`).
- Boxes estimated by the model are drawn dashed, with the note "an estimate of where this was read"
  (`src/components/inspector/original.tsx`).
- Fields and totals that need checking get a "Check" badge (`src/components/inspector/parts.tsx`,
  `src/components/inspector/fields.tsx`).
- Total mismatches show the printed amount, the calculated amount and the difference, with links to the lines.
- One handwritten note is misread on one fixture: "hold for pages view" where the paper says "hold for review".
  The same misread appears in the report. It is shown as a handwritten note with a review warning, so it is not
  presented as certain.

### Source navigation

- `hrefTo` and `readView` keep the page, line, box and estimate flag in the address
  (`src/lib/documents/place.ts`). Values from the address are checked, and anything invalid falls back to
  page 1.
- Every field, total, item row, register row, note, warning source and transcription line links to its page.
  Each source was checked to point at the line that holds its value (above).

### Export, page images and access (local database)

- **Export** (`src/app/api/documents/[documentId]/export/route.ts`):
  - It starts with `requireDocument`.
  - It refuses with 409 unless the document is Ready.
  - It reads one generation through row-level security, and every source carries `documentId`.
  - It sends `private, no-store`.
  - If a newer reading is published during the download, it stops instead of mixing generations.
- **Page images** (`src/lib/documents/page-image.ts` and the image route):
  - They start with `requireDocument`.
  - `get_page_source` checks workspace access again and the page range.
  - Each image is drawn from the original on every request and never stored. It is sent with
    `private, max-age=300` and `Vary: Cookie`.
- **Local checks that pass:**
  - Signed-in users can execute none of the worker, model or actor functions. Anonymous users can't either.
  - `extractions` and `facts` have row-level security, and signed-in users get `SELECT` only.
  - Every `security definer` function sets `search_path = ''`.
  - A signed-in user can't insert into `extractions`, update `facts`, call `save_extraction` or call
    `get_page_source`.
- **Who can read a Ready document**, on extractions, facts, pages and passages:
  - The assigned accountant and the client of the same workspace see all of it.
  - The owner of another firm sees nothing.
  - An accountant who isn't assigned sees nothing.
  - A client of another workspace sees nothing.
- `get_page_source` answers `not_found` for another firm, for an accountant who isn't assigned, and for a page
  beyond the page count.

### Generations, retries, limits, budgets, stale workers (local database)

- **Reading a Ready document again:**
  - The document stays Ready with `refreshing`.
  - A client gets 403, and a second request while one is queued gets 409.
  - Readers keep seeing generation 1 while generation 2 is written.
  - Publishing swaps everything at once and removes generation 1. `index_version` goes up by exactly 1.
- **A worker whose lease runs out:**
  - The job is settled as `worker_lost` and waits before anyone claims it again.
  - The next worker is offered the pages already saved.
  - Every write the old worker tries is refused as `lease_lost`: `save_page`, `save_extraction`, `save_chunks`,
    `publish_document`, `reserve_model_call` and `fail_job`.
- **Pages from Phase 2 (version 1)** are not offered as finished, so they are read again, and the document then
  finishes normally.
- **Model budget:**
  - 30 parallel document calls against a limit of 10 a minute give exactly 10. Chat shares that minute limit.
  - Documents stop at 180 calls a day, and chat can still use the 120 kept for it.
  - A one-page document stops after 12 calls a day.
  - A 429's retry time pauses the model for chat too.
  - Chat refuses anyone outside the workspace.
- **Output limits:**
  - `save_page` refuses 2,001 lines and accepts 2,000.
  - A document over its byte limit fails with `output_too_large`, and none of its rows or usage remain.
  - A Ready document whose re-reading goes over the limit stays Ready on generation 1, with the error shown and
    the new rows removed.

## Release blockers (P0/P1)

None.

## Non-blocking findings

### N1 (P3). The document list's "to check" count includes info notes

- **Where:** `supabase/migrations/20261218010000_extraction.sql:304` sets `review_count` to
  `jsonb_array_length(e.data -> 'warnings')`. That counts every warning, info notes included. The list shows it
  as "N to check" (`src/components/app/document-manager.tsx:136`). The inspector counts only review warnings
  (`src/components/inspector/fields.tsx:10`).
- **Reproduce:** In my local run, a document whose only warning was `info:type_unknown` got `review_count = 1`.
  Among the fixtures, the steel tax invoice has only an info `gstin_format` note.
- **Expected:** The handoff says `review_count` counts "warnings with severity `review`".
- **Observed:** Such a document shows "1 to check" in the list, while the inspector says "None found".
- **Impact:** Only the label is misleading. No data or access is affected, and Phase 4 doesn't read this column.
- **Minimal fix:** Add a new migration that counts `where w->>'severity' = 'review'` inside `publish_document`,
  and recompute the counts of Ready documents. Applied migrations must not be edited.

### N2 (P3). The scorer proves less than its headline numbers suggest

`evaluation/score.ts`:

- `:79–81`: in page tables (the register and the receiving log), a cell passes if its value appears anywhere in
  the row, whatever the column.
- Only 1 of the 173 register rows is checked cell by cell.
- The timber scan's cells cover page 1 only.
- Invented lines that match nothing aren't counted.
- `:96`: an extra warning whose code is already expected isn't counted as a false alarm.
- The register's gross totals aren't summed.

For these fixtures, I closed each gap by hand: all 173 register rows, all 24 timber rows, and the columns of the
receiving log. So the reported results hold, but "446/446 cells" is narrower than it sounds. This is worth a
sentence in the limitations, or column-aware matching later.

### N3 (P3). The retrieval handoff has stale lines

`docs/handoffs/retrieval-contract.md` was written at checkpoint 261207f, and three of its statements no longer
hold:

- `:15` still says production isn't deployed.
- `:237` says the evaluation isn't finished.
- It describes `review_count` as counting review warnings only (see N1).

It is right about everything Phase 4 actually uses.

### Limitations (already in the report, confirmed)

- Model transcription of handwriting can vary from run to run. It is flagged for review, not hidden.
- Boxes estimated by the model are approximate, and passages have no box.
- A printed zero is checked only in a synthetic test.
- The page image is redrawn from the original on each request after its five-minute browser cache expires. That
  is fine at this scale, but it isn't free on large PDFs.

## Discrepancies between the report and the code

- No material ones. The totals, limits, budgets, timings (no new job after 90 s, at most 95 s per page, stop at
  160 s), the refusals for signed-in users and the cache headers all match the code.
- The only text that disagrees is the contract wording in N1 and N3.

## Phase 4 compatibility

- **Branch base:** `codex/retrieval-chat` starts from `9f9b99d`.
- **Overlap with main:** since then, main has changed only the export route and `src/lib/documents/queries.ts`,
  in `d35a2d6`. The Codex branch changes neither file. It touches no file the handoff reserves for Phase 3,
  except the permitted link in the workspace page, so I expect no conflicts. I didn't merge to check.
- **What it relies on, all present and behaving as described:** `chunks.line_start`, `line_end`, `kind` and
  `section`; `documents.index_generation`; `workspaces.index_version`; `facts`; `private.require_workspace`;
  `reserve_chat_call`; `hrefTo`.
  - Readers see only the published generation.
  - `index_version` goes up exactly once per publish.
  - `reserve_chat_call` shares the budget lock.
- **Its own migrations:** it adds `20261218040000_retrieval.sql` and `20261218050000_chat.sql`. These sort after
  the Phase 3 migrations, and the database owner has to apply them when merging.

## Verdict

**PASS WITH NON-BLOCKING FINDINGS.** The extraction is accurate and traceable on the fixtures. It shows when
values are uncertain. Its security and worker fencing hold under local tests. None of the three P3 findings
blocks the release.
