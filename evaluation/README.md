# Evaluation

Scores what Practice Desk reads from the supplied fixtures against what a person reads in them
(`expected.ts`). The fixtures are not in this repository. Unpack them and point `FIXTURES_DIR` at the folder.

| Command | What it runs |
|---|---|
| `FIXTURES_DIR=… npm run eval` | The production reader, extraction and checks, locally. Scans use model answers saved from earlier live calls (`answers/`), so it makes no calls and gives the same result every time. Writes `results/offline.md`. |
| `APP_URL=… FIXTURES_DIR=… npm run eval:live` | Uploads every fixture to a running deployment through its API, in throwaway practices that it deletes afterwards. Scans make real model calls. Writes `results/live.md`. Needs `.env.local` with the server key. |

Each measure has its own count, and the reports show every denominator.

Without the saved answers (set `EVAL_ANSWERS_DIR` to point elsewhere, or use a copy that leaves `answers/` out),
`npm run eval` scores the digital files and lists the scans it could not replay. `register-rows.ts` is generated
from your own copy of the register: `node evaluation/register-truth.mjs <path to 04_GST_sectionwise_invoice_register.pdf>`.
If it holds no rows, the register's row count and sample cells are still checked, but not every row. Unit tests cover the two made-up
layouts (`tests/layouts.ts`).

## What each number counts

| Measure | Denominator (offline run) | How it is checked |
|---|---|---|
| Outcome | 15 files | Ready, or refused for the right reason (the corrupted PDF) |
| Fields | 69 expected header values | Exact value after normalising spaces and money |
| Rows found | 318 expected rows | Row count per invoice or register. Missing and extra rows both count against it: 2 rows read where 1 is printed scores 0 of 1 |
| Rows add up | 9 invoices | Every row's amount summed against the printed net |
| Table cells | 502 cells | The value must sit under the expected **column heading**. Page tables are looked up on their page; invoice rows on the page given in `pages` where the fixture has one (every multi-page invoice row checked here has one). A cell printed blank (`""`) must be read blank; `null` marks a cell that is not checked. A row that is not found fails all its cells. Covers selected rows of each invoice, every row of both timber pages, the receiving log and the register's sample rows |
| Register rows | 173 rows | **Every** row of the GST register, every cell, on the same page. Each extra row read counts as one more failed row. The expected rows (`register-rows.ts`) were read from the PDF's text by `register-truth.mjs`, independently of the app's reader |
| Text | 29 snippets | Present within one page's transcription, never across a page break. On multi-page files every snippet names its page |
| Handwriting | 9 notes | Read as written; a mark the person cannot read either counts when reported as unreadable |
| Warnings | 14 expected | Each expected warning code is raised |
| False alarms | – | Review-severity warnings with a code not expected for that file. Information notes are not counted |

`npm run eval` asserts every measure above, not only the outcome: any shortfall fails the run, except handwriting,
which allows one miss (explained below). `tests/unit/eval-score.test.ts` checks the scorer itself on made-up
readings.

Latest offline result, with the corrected scorer (December 2026): every measure is complete except handwriting,
8 of 9. The same totals as the earlier scorer, which gave credit for extra rows, skipped blank cells and searched
snippets across joined pages; the earlier figures in the Phase 3–6 reports came from that scorer. On the flat photo of the timber
page the saved model answer reads "hold for review" as "hold for pages view"; the rotated photo of the same page
reads it correctly. Handwriting is the least stable part: a fresh live call can read a different word, which is
why every handwritten value is flagged for review.

Some things are not measured:

* Boxes are not compared with hand-drawn boxes.
* A line the model invents that matches no expected cell or snippet is not counted.
* Outside the register and the timber pages, cell checks cover selected rows of each digital invoice, plus the
  sum of every row's amount against the printed net.
* Search and answers are measured separately, by `tests/unit/chat-fixtures.test.ts` (which evidence ranks where
  for each fixture question) and by the answer-check tests; see the
  [retrieval report](../docs/reports/phase-4-retrieval-chat.md).
