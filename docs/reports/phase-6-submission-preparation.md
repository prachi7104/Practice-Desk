# Submission preparation

Prepares the released app for evaluation. No application code changed, so production was not redeployed; one
integration test was fixed.

## Release state

| | |
|---|---|
| Main before this work | `c2ff994aa183f9de3f1183df8b21df1060e5c56b`, equal to `origin/main`, clean |
| Application deployed | `16818a3e2ff8c733dad81a5167c73dcdc6652f7a`, https://practice-desk-sable.vercel.app |
| CI | 50034595874 on `16818a3` and 50036023706 on `c2ff994`: both jobs (`checks`, `security`) green |
| Hosted migrations | Up to `20261218080000_chat_helpers_definer.sql` |
| Repository | Private; one remote branch (`main`). The local branches `codex/phase-5-frontend` and `codex/retrieval-chat` were never pushed |

## Delivered

- [Requirements matrix](../submission/requirements-matrix.md): every brief requirement across the five rubric
  categories, with implementation, evidence, demo step, status and limitation. Missing evidence is kept apart from
  missing functionality.
- [Demo guide](../submission/demo-guide.md): sections A–F with the real routes, seeded practices and
  ready-to-copy questions.
- [Evaluation](../submission/evaluation.md): 16 checks, seven kinds of evidence kept apart, measured performance,
  one limitation and the next improvement.
- HLD: measured-vs-estimated table, capacity plan, monitoring signals, fairness and shared limits, dependency
  failures, cost trade-offs. LLD: an upload-to-search sequence diagram; `conflict` marked as reserved.
- README: screenshots, reviewer links, environment table, the full tool disclosure including Codex's interface
  work and Claude Code's takeover.

## Requirements covered

All five rubric areas, including the two marked required: cross-firm isolation and client-level access control.
The matrix rates three items **Partly met**: handwriting (8/9, readings vary), "not found" wording when the
model declines, and conflicting sources (all alternatives are cited, but no explicit "these disagree" answer).

## Gaps

No submission-blocking gap in the application, so no application code was changed. One flaky integration test was fixed (below).

| Kind | Gap |
|---|---|
| Functionality | No member or document removal, no ownership transfer; filled-in PDF form fields not read; no embedding search; the `conflict` status is never set |
| Evidence | Chat with a real model on the production URL; the chat model-unavailable path live; 50 real files in one workspace through the browser |

**One finding, a design trade-off and not a defect.** Answers are reused only while every document in scope is
Ready (`src/lib/chat/workflow.ts:29`). A demo client that holds a failed file therefore regenerates answers,
though it still reuses retrieval. The demo guide sends the damaged file to the empty Document Intake workspace.

## Tests newly executed

| Test | Result |
|---|---|
| `npm test` | 179 passed, 1 skipped (the opt-in PostgreSQL fixture suite) |
| Focused concurrency test, below | 8 of 10 assertions over two runs; both failures are designed safeguards, explained below |
| Link check over README, HLD, LLD and the submission documents | All relative links and anchors resolve |
| Hosted demo state, read-only SQL | As expected (Demo readiness) |
| CI on the first documentation commit (`3cf29ec`, run 50040214712) | `checks` passed; `security` failed one integration test, "returns an id at once, then reads every page and publishes". Cause, reproduced on the local database: the test searches for the first segment of a random UUID, and a segment such as `50e43ded` is parsed as a number by `to_tsquery` but not inside the hyphenated text (4,041 misses in 100,000 samples). A test flake, not a product fault. Fixed in the test with a letter prefix (0 misses in 100,000) |

### Focused concurrency test

Disposable local stack only (Docker Supabase `practice-desk-phase5`, Codex's, left running), on a production
build at 127.0.0.1:3167. Network calls outside localhost were blocked. OCR was replayed from
`evaluation/answers` with a 20-second hold on the model read, so the upload stayed Processing long enough to
act. The chat model was a stub that picks known sentences. No Gemini calls, nothing on the hosted database.

| Step | Observed |
|---|---|
| Rao & Menon owner uploads `03_scanned_invoice.png` to Juniper | Processing within 9 s |
| Juniper question while it processes | 201; searched 6 Ready documents, reported 1 processing; the scan not in the evidence |
| Shah Ledger owner uploads the damaged PDF to Cedar | Failed, `pdf_damaged`, stage extraction; Cedar's next question answered, reporting 1 failed |
| The scan reaches Ready | After 30 s; the same question now has it first in the evidence (fresh retrieval) |
| Same bytes again | "Already here as "03_scanned_invoice.png". Nothing was added."; one row; total 8 documents (7 before + 1); next question reused retrieval |
| Shah Ledger owner calls Juniper's documents and question API | 404 and 404 |
| Second run: Shah Ledger asks while a Juniper upload is processing | Answered (§13.2, 14 calendar days) in 146 ms; the Juniper upload stayed Processing, then reached Ready |
| Same question in other case and spacing | Retrieval reused; answer regenerated, because Cedar now held a failed file (the rule above) |

The two failed assertions. First, the first run asked Cedar's question in the same second as its own damaged upload
changed status. The route returned 409 `index_changed` ("ask again"). That is the snapshot safeguard working:
documents in the same workspace changed while answering. It is not cross-firm interference. The second run
isolated the cross-firm case and passed. Second, the reuse assertion expected a reused answer, but Cedar
then held the failed file, so only retrieval was reused, as designed.

## Evidence reused

All verified against the reports and result files, not copied from the brief:
- Offline evaluation (`evaluation/results/offline.md`): 15/15 outcomes, 14/14 types, 69/69 fields, 318/318 rows,
  9/9 sums, 502/502 cells, 173/173 register rows, 29/29 snippets, 8/9 handwriting, 14/14 warnings, 0 false alarms.
- Live evaluation on production, 2026-12-17: the same, except 446/446 cells from an earlier cell set and no
  register-row measure.
- Phase 4: six real Gemini chat requests, a signed-in smoke test, and integration against production (85 passed,
  22 skipped by design, 0 failed).
- Phase 5: 12/12 screen tests, 7/8 workflows (upload confirmed separately), production public-page checks.

## Demo readiness

Read-only SQL on the hosted project:

| Practice | Members | Workspaces and documents |
|---|---|---|
| Rao & Menon Accountants | owner, admin, accountant (Juniper), client (Juniper) | Juniper Transit 3 Ready, Meridian Venue Works 4 Ready, Document Intake empty |
| Shah Ledger Partners | owner | Cedar Fulfilment 2 Ready |

All five accounts are confirmed, not banned and have passwords. Their logins are in the ignored
`.demo-credentials.json`, unchanged. The owner, accountant and Shah Ledger owner accounts signed in on
2026-12-17. **The admin and client accounts have never signed in on production**, so their passwords are not yet
proven. I did not sign in to production, and no demo data, password or setting was changed. Fixtures not
preloaded (`04_OCR_And_Recovery`, the Cedar receiving log) have upload steps in the demo guide.

## Security preflight

| Area | Result |
|---|---|
| Tracked files | No `.env` file except `.env.example` (placeholders); no keys, certificates or credential files |
| History, every branch | Searched every commit for Supabase secret and publishable keys, Google API keys, JWTs, GitHub and Slack tokens, private keys, and literal password assignments. One hit: the CI placeholder `sb_publishable_placeholder…` (`da623fd`). No real secret. Nothing to rotate |
| Personal data | Prachi's email appears in no tracked file and no commit. Screenshots show only fictional local accounts (`@example.test`). Demo logins follow the pattern in `scripts/seed-demo.ts`; their passwords are random and only in the ignored file |
| Ignored locally | `.env.local`, `.demo-credentials.json`, `.vercel/`, `.claude/`, `.playwright-mcp/`, `supabase/.temp/`, build output |
| Saved OCR, register truth, expected values | Transcriptions of the fictional fixtures. No real party or identifier: the pack's README says its identifiers are invalid and nothing comes from real files |
| Fixtures | Never committed (the only PDF in history is the project's own `tests/fixtures/password-protected.pdf`). The brief grants no redistribution right, so `evaluation/README.md` and the demo guide tell reviewers to use their own copy |
| Fonts | Geist and Manrope ship with their SIL OFL files beside them in `src/app/fonts` |
| Identifiers | The Supabase project ref and Vercel URL appear in docs. They are identifiers, not secrets; access depends on keys that are not in the repository |
| Visibility | GitHub reports PRIVATE |

**No release blocker.**

## Main commit

The commit that adds this report; its SHA is given in the final message of this phase and on GitHub.

## Owner actions (Prachi)

1. Sign in once on production as the **admin** and the **client** from `.demo-credentials.json`, and confirm both
   work. If one fails, ask for a reset into that ignored file.
2. Put the demo logins in the private submission form, following the private checklist
   (`.demo-credentials-checklist.md`, ignored, at the repository root).
3. At submission: make the repository public, then submit with the final main SHA.
4. Open the app within a few days of review so the free database does not pause; restore it from the Supabase
   dashboard if it does.
5. Optional: delete the local `codex/*` branches once their work is no longer needed (both are merged or
   superseded on main and were never pushed).

## Before the final audit

- Main is pushed and CI is green on the final SHA.
- `/api/health` reports the database reachable.
- The deployed commit is still `16818a3` unless code changes; documents need no redeploy.
- The repository is made public only at submission, after one more look at `git log --all` for secrets.
