# Evaluation

Scores what Practice Desk reads from the supplied fixtures against what a person reads in them
(`expected.ts`). The fixtures are not in this repository. Unpack them and point `FIXTURES_DIR` at the folder.

| Command | What it runs |
|---|---|
| `FIXTURES_DIR=… npm run eval` | The production reader, extraction and checks, locally. Scans use model answers saved from earlier live calls (`answers/`), so it makes no calls and gives the same result every time. Writes `results/offline.md`. |
| `APP_URL=… FIXTURES_DIR=… npm run eval:live` | Uploads every fixture to a running deployment through its API, in throwaway practices that it deletes afterwards. Scans make real model calls. Writes `results/live.md`. Needs `.env.local` with the server key. |

Each measure has its own count, and the reports show every denominator. Unit tests cover the two made-up
layouts (`tests/layouts.ts`).

## What each number counts

| Measure | Denominator (offline run) | How it is checked |
|---|---|---|
| Outcome | 15 files | Ready, or refused for the right reason (the corrupted PDF) |
| Fields | 69 expected header values | Exact value after normalising spaces and money |
| Rows found | 318 expected rows | Row count per table and page |
| Rows add up | 9 invoices | Every row's amount summed against the printed net |
| Table cells | 502 cells | The value must sit under the expected **column heading**, in a row on the right page. Covers selected rows of each invoice, every row of both timber pages (page 2 of the two-page scan included), the receiving log and the register's sample rows |
| Register rows | 173 rows | **Every** row of the GST register, every cell, on the same page. The expected rows (`register-rows.ts`) were read from the PDF's text by `register-truth.mjs`, independently of the app's reader |
| Text | 29 snippets | Present in the transcription of the right page |
| Handwriting | 9 notes | Read as written; a mark the person cannot read either counts when reported as unreadable |
| Warnings | 14 expected | Each expected warning code is raised |
| False alarms | – | Review-severity warnings with a code not expected for that file. Information notes are not counted |

Latest offline result: every measure is complete except handwriting, 8 of 9. On the flat photo of the timber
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
