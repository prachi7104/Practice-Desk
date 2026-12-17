# Evaluation

Scores what Practice Desk reads from the supplied fixtures against what a person reads in them
(`expected.ts`). The fixtures are not in this repository. Unpack them and point `FIXTURES_DIR` at the folder.

| Command | What it runs |
|---|---|
| `FIXTURES_DIR=… npm run eval` | The production reader, extraction and checks, locally. Scans use model answers saved from earlier live calls (`answers/`), so it makes no calls and gives the same result every time. Writes `results/offline.md`. |
| `APP_URL=… FIXTURES_DIR=… npm run eval:live` | Uploads every fixture to a running deployment through its API, in throwaway practices that it deletes afterwards. Scans make real model calls. Writes `results/live.md`. Needs `.env.local` with the server key. |

Each measure has its own count, and the reports show every denominator. Unit tests cover the two made-up
layouts (`tests/layouts.ts`).

Some things are not measured:

* Boxes are not compared with hand-drawn boxes.
* A line the model invents that matches no expected cell or snippet is not counted.
* For digital PDFs, the cell checks cover selected rows, plus the sum of every row's amount against the printed net.
