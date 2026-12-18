# Phase 2 report

17 December 2026. Uploads, storage and background processing work on the live site. Reading scans, invoice
tables, search and chat are **not** built, and this report does not claim them.

| | |
|---|---|
| Live app | https://practice-desk-sable.vercel.app |
| Branch and commit | `main`, code at `55ba60c`. Later commits change documentation and tests only. |
| Deployment | `dpl_73bLHJ2tgFttWAn5nikSvPEBePPG`, Vercel Hobby, Mumbai, Node 24 |
| Database | `uklwdmjdqydhudikczws`, free plan, migrations up to `20261217060000` |
| CI for `55ba60c` | [Passed](https://github.com/prachi7104/Practice-Desk/actions/runs/49904522329) on an empty database |

## What works

Choose several PDF, PNG or JPEG files, watch each one upload, and follow it from Queued to Ready or Failed.
Digital PDFs are read page by page into stored lines and searchable passages. People with access can open the
original and see what was read. Staff can retry a failed file. Work continues with no browser open.

Scans and photos are stored and marked **Failed**, with the reason. They are never marked Ready.

## Phase 1 findings

| # | Finding | Status |
|---|---|---|
| F1 | No script policy; password change without the old one | Fixed. Every page allows only scripts with a fresh nonce. Sign-in, sign-up, invite and upload checked in a real browser. Changing a password now needs the current one; tested. |
| F2 | Client access on reads rested on one layer | Fixed. The guard checks the assignment itself. CI breaks the database policy on purpose and the guard still refuses. |
| F3 | Copied token works after sign-out | Documented in the README, HLD and LLD. Up to an hour, read-only, within current access. |
| F4 | Malformed names gave 500 | Fixed for names and filenames, in the app and the database |
| F5 | Demoted manager's invites could come back | Fixed. Withdrawn for good. |
| F7 | No limits | Fixed. Limits are database values, checked under a lock. |
| F8 | Untested race and expiry | Tests added for both |
| F9 | Wrong statements in the documents | Corrected, including the invented printed text in the OCR sample |
| F6, F10, F12 | Invite preview, packages, role-change confirmation | Left, as low priority. An error page was added. |
| F11 | Old deployments and secret | Secret replaced. **Old deployments still need you**; see [Blockers](#blockers-and-limits). |

## Database

| Migration | Adds |
|---|---|
| `…010000_names_limits_invites` | Text rules, `limits`, `firm_limits`, invite withdrawal |
| `…020000_documents` | Documents, pages, passages, and the private upload, job and cleanup tables |
| `…030000_uploads` | Upload and cleanup functions |
| `…040000_jobs` | Job functions |
| `…050000_scheduler` | The once-a-minute check |
| `…060000_one_copy_per_upload` | Fixes from review |

- **Grants:** signed-in users get `select` on pages and passages, and on every `documents` column except the
  storage path and hash. `service_role` still has no table access. `private` tables have no grants.
- **Policies:** three new read policies. Pages and passages appear only once their document is Ready.
- **Functions:** 20 new, executable only by the server. They are listed in the [LLD](../../LLD/README.md#write-functions).

The security advisor reports six tables without policies, which is intended because nobody may read them, and
leaked-password checking, which is off.

## Uploads, duplicates and cleanup

The [LLD](../../LLD/README.md#uploads) has the full flow. These were checked against real storage:

| Behaviour | Result |
|---|---|
| Sending twice to one address, with or without forced overwrite | Refused |
| Same address after its object is deleted | **Works again.** So cleanup replaces the object with one byte and deletes that after the address has died. |
| Pointing the address at a stored document | Refused |
| Two overlapping sends to one address | The slower one was refused. The design does not depend on this. |
| Wrong declared type, HTML named `.pdf`, empty, over 10 MB | Refused |
| Same bytes five times at once | One document, one job |
| One upload finalized eight times at once | One document, one stored copy |
| Same bytes in another client or practice | Separate documents, with no hint that the other exists |

## Jobs

At most two run at once and one per practice. A lease lasts 180 s. A temporary failure is retried after 30 s
and then 2 minutes, three attempts in all. Being told to wait uses no attempt, but nothing waits longer than 24
hours. Finished pages are never read again. A document appears whole or not at all.

Tests with many real connections cover: 12 workers claiming at once, a worker that lost its lease being refused
all eight kinds of write, resuming after a stop, three failures, parallel retries, and incomplete output.

## Scheduler

`pg_cron` checks every minute and calls the app only when work is due. The secret was created inside the
database and passed to Vercel without being shown. The unused Phase 1 value is gone.

| Live check | Result |
|---|---|
| Files queued without calling the app | Ready after 15, 16 and 16 s in one run, 44 to 46 s in another. It depends on when the next minute starts. |
| Five wake-ups at once, five files | Each processed once; index version rose by exactly five |
| Worker died holding a job | Ready 100 s later, on the second attempt, in both runs |
| Nothing to do for 130 s | Checks ran; no request was sent |
| Calls without a valid signature | 401 |
| Schedule so far | 63 of 63 checks succeeded. 43 calls: 42 answered 202, and one 401 in the minute between changing the secret and deploying it. |
| Secret in request history, schedule history, API or browser bundle | Not found |

## Live fixture results

All 15 sample files were sent to the live site three at a time. Uploading took 6.6 s and everything had finished
after 12.8 s. Each took one attempt.

| File | Result | Pages | Passages |
|---|---|---|---|
| Vendor agreement | Ready, 3.2 s after it was filed | 24 | 73 |
| GST invoice register | Ready | 7 | 34 |
| Steel tax invoice, steel distributor invoice | Ready | 2 each | 6 each |
| Cold chain service notice | Ready | 2 | 5 |
| Footwear invoice, credit note | Ready | 1 each | 3 each |
| Text invoice | Ready | 1 | 1 |
| Corrupted invoice | Failed: damaged | | |
| Timber scan, registration scan, receiving log (page 2), three images | Failed: reading scans isn't available | | |

This shows that text was read and stored. I did not score it against expected values; that comes with extraction.

## Commands

| Command | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Pass, 0 warnings allowed |
| `npm test` | 104 passed, 0 failed |
| `npm run test:integration`, CI | 102 passed, 0 failed, 5 skipped (the live scheduler tests) |
| `npm run test:integration`, live site, final code | 85 passed, 0 failed, 22 skipped (they need a database no worker uses) |
| Queue tests on the hosted database, before the schedule was switched on | 20 passed, 0 failed |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |

Every test has passed in at least one of these places. Earlier runs had failures. One was a real fault: a
loading screen made refused pages answer 200 instead of 404. I removed it. The others were mistakes in tests.

**In a real browser** (local production build, same database): sign-in, upload, a batch of eight with one wrong
type, duplicate notice, reading a 24-page document, Back, switching client during an upload, and an invite from
creation to joining. There were no script-policy errors. On the live site I tested the same actions over HTTP, not
by clicking.

## Independent review

A separate reviewer read all the code and found no way for one practice or client to reach another's data. It
reported two serious problems and eight smaller ones.

| Finding | Outcome |
|---|---|
| Repeating finalize could store far more than the limits allow | Fixed and tested |
| Filled-in form values, or text in a broken font, could be missing from a Ready document | Fixed and tested. Such pages now fail with a reason. |
| One person could hold a practice's whole upload allowance | Reduced: five unfinished uploads each, and failed ones are cancelled. Two people could still do it. |
| A small PDF could use up the function's memory | Reduced: pictures over 40 million pixels are refused. PDF.js still shares the process. |
| Back showed an old list | Fixed; checked in a browser |
| Publishing and a duplicate could deadlock | Fixed; 40 forced overlaps on a scratch database, none deadlocked |
| Time budget could pass Vercel's limit | Fixed; not tested by forcing a slow run |
| Message told people to upload again when that could not help | Reworded |
| Checks for updates continued after access was removed | Fixed and tested |
| Gaps in tests | Filled, except a real storage outage during cleanup, which is only simulated |

## Clean-up

Test accounts, practices and documents are deleted. The database is back to 2 practices, 5 demo accounts and no
documents. When this was written, storage still held 208 small placeholders from test uploads and
11 files awaiting removal, 19 KB in all. They are scheduled, and the last goes about three hours after the tests.
Unfinished test uploads also reserve 325 MB of the app's 650 MB allowance for up to 30 minutes.

## Blockers and limits

**Needs you:**

1. Delete the old Vercel deployments, at least `practice-desk-g5if2hpm8` and `practice-desk-mj3j0508y`. They need a
   Vercel sign-in to open, and deleting them needs the account owner.
2. Make the repository public before submitting.
3. Restore the paused Supabase project `skillsync-guest-demo` once this is over.

**Known limits:**

- A PDF with one scanned page fails as a whole until scans can be read.
- A font that maps letters to wrong but ordinary characters cannot be detected.
- Documents cannot be deleted yet.
- Integration tests share the hosted database with the demo, and the app's storage allowance with it.
- Nothing has been tested under sustained load.

## Changes from the design

| Design | Built | Reason |
|---|---|---|
| 20 unfinished uploads per person | 5 | Each holds 10 MB of the practice's 100 MB, so 20 let one person block everyone |
| Worker started by the schedule | Also started by finishing an upload or pressing Retry | Nobody waits for the next minute. The schedule remains the guarantee. |
| Shared secret in the request | Signature of the time | `pg_net` stores request headers in a table |
| Delete an unused upload | Replace it with one byte first | Deleting makes the old address work again |
| Four upload routes | A fifth, to cancel | Returns the room held by a failed upload |

## For Phase 3

- **Reading scans:** implement `Extractor` from `src/lib/processing/contract.ts` and choose it per page where
  `pdf-text` now refuses. Throw `deferred` with `waitSeconds` when Gemini asks for time. A step must finish within
  20 s or renew its own limit, because pages time out.
- **Pages** are stored as `{ version: 1, lines: [{ text, box }] }`. Boxes are fractions of the upright page. Add new
  fields under a new version. `extractor` names what produced a page, so old output can be found and redone.
- **Passages** carry page and line range, so a citation can point to exact lines. Write a new set under the next
  `generation`; readers see only the published one.
- **Answer cache:** include `workspaces.index_version` in the key. It rises by one each time a document is published.
- **Files that failed only because scans were not readable** keep their saved pages, so Retry will continue them.
- **Gemini's free tier** allows 500 requests a day on `gemini-3.5-flash-lite` and 20 on the stronger models. Plan for
  one model call per scanned page, and count calls in the database.
- Document text is data. It must never be treated as instructions, and is always shown as text.

Stopped here for acceptance.
