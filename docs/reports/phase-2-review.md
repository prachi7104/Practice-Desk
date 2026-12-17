# Phase 2 independent review

Reviewed 17 December 2026 at commit `9c4f6b6` (code at `d0015ca`), against the live deployment
`dpl_73bLHJ2tgFttWAn5nikSvPEBePPG` and Supabase project `uklwdmjdqydhudikczws`.

## Verdict: PASS WITH NON-BLOCKING FINDINGS

| Severity | Count | Blocks Phase 3 |
|---|---|---|
| P0 critical | 0 | |
| P1 high | 0 | |
| P2 medium | 1 | No. Fix F1 before Phase 3 starts storing more output per page. |
| P3 low | 6 | No |

I found no way to read or change another practice's or client's documents, to publish part of a document, or to
get two workers to write to one job. Atomic publication, authorization, duplicate handling under load, the real
schedule and refusal of stale workers all have direct evidence.

**Inputs read:** the UBI brief, the approved design, the planner's Phase 2 order, the Phase 1 review, the Phase 2
report, and all Phase 2 migrations, server code and integration tests. No product code was changed.

## Findings

### F1 (P2): A tiny PDF can expand into tens of megabytes of database rows

- **Where:** `src/lib/processing/pdf-text.ts:72-108` (no limit on a page's text);
  `supabase/migrations/20261217040000_jobs.sql:96-126` (`save_page` and `save_chunks` accept any amount);
  `supabase/migrations/20261217020000_documents.sql:193-207` (no limit covers stored text)
- **Reproduce:** make a compressed PDF whose pages repeat thousands of short lines, and upload it as a client user.
- **Expected:** a file's stored output is limited, like its size and page count.
- **Observed:**

  | File | Where | Result | Database growth |
  |---|---|---|---|
  | 28 KB, 2 pages | Live site | Ready in 5.8 s | 5.1 MB |
  | 22 KB, 60 pages | Scratch database, real worker code | Ready in 68 s | 63 MB, 49,980 passages |

- **Impact:** the free database holds 500 MB and is shared by every practice. By calculation, about eight such
  files would fill it. Anyone can sign up and create a practice, and documents cannot be deleted in the app. The
  100 MB and 650 MB storage limits do not see this, because they count files only. This affects availability, not privacy.
- **Minimal fix:** limit text per page and per document in the extractor, failing with a clear permanent reason.
  Enforce the same limit in `save_page` and `save_chunks`. Add a stored-text total per practice.
- **Blocks Phase 3:** no. Do it first, because scans and tables will add more output to each page.

### F2 (P3): Overlapping finalize calls can give the wrong answer

- **Where:** `src/lib/uploads/service.ts:59-66`; `20261217060000_one_copy_per_upload.sql`, first lines of
  `stage_upload`; claim at `LLD/README.md:144` ("Repeating is safe")
- **Reproduce:** upload one new file and call finalize five times, 150 ms apart.
- **Expected:** the same answer each time. The Phase 2 order asks for a "same stable result".
- **Observed:** on the live site, 10 files and 50 calls gave **10 answers of `duplicate: true` for files that were
  new, and one 415 "This isn't a PDF, PNG or JPEG" for a valid PDF**. I reproduced both step by step locally:
  - The first call finishes before the second reaches `stage_upload`. That returns the document without its
    duplicate flag, and the app assumes `true`.
  - The first call finishes and cleanup replaces the upload with its one-byte placeholder. The second call then
    downloads the placeholder and rejects it.
- **Impact:** wrong message only. There was always one document and one job, the filed original was untouched, and
  asking again gave the right answer. The browser retries finalize by itself after a dropped connection, so a real
  user can see this.
- **Also a flaky test:** "finalizing one upload repeatedly, even at once, always gives the same answer" failed in 5
  of my 48 local runs of the upload tests, once on unchanged code. It can fail CI at random.
- **Minimal fix:** before returning a rejection or a staged document, call `begin_finalize` again and return its
  stored result if the upload is already finalized.

### F3 (P3): Cleanup and finalize can deadlock at the moment a reservation expires

- **Where:** `20261217030000_uploads.sql:197-215` (`claim_cleanup` locks the cleanup row, then the upload) against
  `:99-104` (`close_upload`) and `stage_upload`, which lock them the other way round
- **Reproduce:** make an upload's cleanup due, then finalize or cancel it while cleanup runs.
- **Expected:** one waits for the other. **Observed:** 22 of 25 forced overlaps ended in Postgres error `40P01`.
- **Impact:** small. It needs a finalize at the 30-minute expiry. The person gets a 503, which the browser
  retries, or that worker pass stops until the next minute. Nothing was lost. Production logs show no deadlock.
- **Minimal fix:** lock the upload row first in `claim_cleanup`, with `skip locked`.

### F4 (P3): Eight protections can be removed without any test failing

All eight work today; my own tests confirm the ones marked †. The gap is that a later edit could break them unnoticed.

| Protection | Where | Seen when removed |
|---|---|---|
| One running job per practice † | `20261217040000_jobs.sql`, `claim_job` | Two ran. The test's overall limit of two hides it. |
| Job row lock on every worker write † | `hold_lease` | 20 parallel publishes all succeeded and `index_version` rose by 20 |
| Yielding uses no attempt † | `yield_job` | Tests still pass |
| Second call may not bring different bytes † | `stage_upload`, `finalize_upload` | Tests still pass |
| Copy must not overwrite, and a failed copy stops finalize | `src/lib/uploads/service.ts:67-69` | Tests still pass |
| The worker renewing its lease while it works | `src/lib/processing/worker.ts`, `processJob` | Tests cover the database function, not the timer |
| `stopAtErrors` when reading PDFs | `src/lib/processing/pdf-text.ts` | Tests still pass |
| Refusing the scheduler when no secret is set | `src/lib/processing/scheduler-signature.ts` | Tests still pass |

- **Minimal fix:** add tests for at least the first two.

### F5 (P3): The cancel route starts the worker but is missing from the build's file list

- **Where:** `next.config.ts:10-14`; `src/app/api/workspaces/[workspaceId]/uploads/cancel/route.ts:16`
- **Expected:** every route that starts the worker lists the files PDF.js needs, as the comment there says.
- **Observed:** a local build leaves `@napi-rs/canvas` out of this route. Live, Vercel puts all worker routes in one
  function, so the files are present. The sample PDFs also read identically without that package.
- **Impact:** none today. It depends on how Vercel groups routes.
- **Minimal fix:** add `/api/workspaces/*/uploads/cancel` to the list.

### F6 (P3): Finished upload records are never removed

- **Where:** `private.uploads`; nothing deletes rows
- **Observed:** 468 finished rows remained after a local run of 480 uploads.
- **Impact:** slow growth, small rows. **Minimal fix:** trim rows older than a few days from the daily schedule.

### F7 (P3): Every error while reading a PDF is treated as a damaged file

- **Where:** `src/lib/processing/pdf-text.ts:44-48` and `:58-66`
- **Expected:** a server fault, such as a missing worker file, is retried. **Observed, from the code:** any
  exception becomes the permanent failure `pdf_damaged`.
- **Impact:** a bad deployment would tell people their good files are damaged. Staff can retry them afterwards.
- **Minimal fix:** treat only PDF.js's own file errors as permanent, and the rest as temporary.

## Phase 1 fixes

I reran my full Phase 1 attack script on the live site. The only differences were the intended fixes.

| Phase 1 finding | Result |
|---|---|
| Script policy | Fixed. Seven pages, including errors, each had their own nonce, no `unsafe-*`, and no script without it. |
| Password change | Fixed. Refused with no current password or a wrong one; accepted with the right one. |
| Workspace guard | Fixed. On a separate database I opened the workspace policy to everyone, then documents, then memberships, then turned row-level security off. An unassigned accountant still got 404 for the client and the document every time. |
| Malformed names | Fixed. NUL, lone surrogate, zero-width and direction-changing names all give 400. |
| Revived invites | Fixed. Still 410 after the creator is promoted again. |
| Limits | Fixed. They hold under parallel requests, locally and on the live site. |

## Requirement coverage

| Phase 2 requirement | Result | Evidence |
|---|---|---|
| 2A Phase 1 fixes | Met | Above |
| 2B Tables, keys, permissions | Met | Live functions and constraints match the migrations exactly |
| 2C Direct private uploads | Met, except repeat answers (F2) | 33 live checks |
| 2D Duplicates and limits | Met | 80 parallel reservations stopped at 100 MB; the app-wide limit also held |
| 2E Durable jobs | Met | Races below |
| 2F Real PDF reading | Met; needs F1 | All 1,278 lines read from the sample PDFs appear in passages |
| 2G Production schedule | Met | Live evidence below |
| 2H Document screens | Code and routes reviewed | I did not click through them in a browser |

## Evidence

### Project checks

| Command | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| `npm test` | 104 passed |
| `npm run test:integration`, live site | 85 passed, 22 skipped, in 624 s. Matches the report. |
| CI for `9c4f6b6`, run `49907516445` | 104 unit; 102 passed and 5 skipped. Matches the report. |
| `npm audit` | 0 vulnerabilities |

### Live site

Throwaway accounts, ordinary sessions, real Storage:

- **Roles:** 59 combinations of document and upload route with role were all correct.
- **Direct database access:** 30 writes to documents, pages, passages and `index_version` were refused. All 20 new
  functions were refused to an owner, a client user and an anonymous caller. Storage path and hash are unreadable.
- **Upload address:** lasts two hours, for one path. Replay, forced overwrite and resumable uploads were refused before
  and after cleanup. A file sent after the reservation expired was replaced by a placeholder and its room returned.
- **Disguised files:** stored and served as what their bytes are. HTML with a PDF marker is never served as HTML.
- **Filenames:** paths, NUL, surrogates and hidden characters refused; no filename ever reached a storage path.
- **Partly read file:** Failed, and its finished page was not visible.
- **Access removed:** document, original and list gave 404 at once. Links to originals died within a minute.

### Schedule and worker

| Check | Result |
|---|---|
| Files queued without calling the app | Ready after 31, 31 and 32 s |
| Five wake-ups at once, five files | Each processed once; version rose by exactly five |
| Worker that vanished | Recovered after 94 s, on attempt two |
| Nothing due | Checks ran, no request sent. Request history shows the same gap. |
| Missing, wrong, malformed, user or server-key credentials | 401, all seven |
| Schedule history | 120 of 120 runs succeeded, none longer than 0.54 s |
| Request history | 61 answers of 202, one 401 just after the secret changed, no timeouts (limit 10 s) |
| Secret | The schedule sends a signature of the time, never the secret, and the signature header is not in Supabase's logs. Only the server key and the owner can read the secret, through SQL that the API does not expose. |
| Limits in production | 2 GB memory, 170 s, Node 24. The worker starts no page after 120 s. |

### Races and interruptions (local)

These used the project's real worker code and migrations, with a separate database connection per worker.

- **Limits:** 48 jobs and 24 workers: never more than two at once in 2,846 samples, never more than one per practice.
- **Fairness:** a small practice was served at once behind 11 waiting files.
- **Stale workers:** 0 of 360 late writes accepted. 20 parallel publishes gave one success and one version step.
- **Retries:** 40 rounds of failure, five retries and two claims never gave more than one retry or worker.
- **Interruptions:** 13 worker steps, each stopped three ways. Every file later became Ready, whole, once.
- **Publishing:** I killed the connection at each of its three writes. Nothing was visible, the version did not move,
  and a later run published once.
- **Uploads:** 500 injected faults over 480 uploads lost no original, left no untracked file and counted none twice.

### Breaking protections on purpose

| Changed | Number | Noticed by the project's tests | Not noticed |
|---|---|---|---|
| Database rules | 36 | 28 | 4 gaps (F4), 4 backed by a second check |
| Application code | 30 | 21 | 5 gaps in 4 rows of F4, 2 backed by the database, 1 error code, 1 covered by a test I did not rerun |

The first application run was discarded: a test cache had reused old results. I reran all 30 with the cache off and
confirmed each change was applied. My race tests were also run against broken locks, and caught them.

### Repository

No credentials, keys or client data in the files or history. The one PDF fixture is a small password-protected test
file. Application logs contain ids and codes only. No AI attribution in commits.

## Not verified

- **Vercel's own runtime logs.** I checked the logging code, not its stored output.
- **The document screens by clicking**, locally or live.
- **A real Storage outage, sustained load, and a run that reaches Vercel's 170 s limit.** The first was only simulated.
- **Filling the live database.** The eight-file figure in F1 is a calculation.
- **Deletion of the old Vercel deployments.** Only the account owner can do this.

## Remaining risks

- About 13 accounts with unfinished uploads can hold the whole 650 MB allowance for 30 minutes.
- A PDF with a picture under a quarter of the page is Ready with a warning, so text inside that picture is missing.
- Supabase's own request logs contain signed upload and download addresses until they expire.
- Integration tests share the demo database and its storage allowance. Avoid running them during a demo.
- Leaked-password checking is off. The repository is still private and must be made public before submission.

## Clean-up

My test accounts, practices and documents are gone: the live database has its original 2 practices and 5 accounts, and
no documents or jobs. 296 tiny placeholder files (2.7 KB in all) remain from all test uploads, all tracked and due for
removal by 01:12 UTC on 17 December. 100 MB of reserved room from the last test run frees itself within 30 minutes. My
scratch database is stopped. My test runs also wrote to the ignored cache in `node_modules`; I moved those
files out and the project's tests still pass.

## Recommendation

Accept Phase 2. Start Phase 3 with F1, then F2, because it also causes random test failures. F3 to F7 can follow.
