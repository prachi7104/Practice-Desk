# Final remediation and publication preparation

> **Later:** the remediation was committed as `6848fd1` and deployed with Phase 7 (`549ee7d`). See the [Phase 7 report](phase-7-competitive-hardening.md). The results below are kept as written. The sanitized candidate described here was regenerated in Phase 7.

Date: 2026-12-17. Response to the [final audit](final-audit.md) (verdict HOLD) and to the grounding findings of the
offline [retrieval experiment](../../evaluation/retrieval-experiment/README.md).

**Verdict: READY WITH NON-BLOCKING LIMITATIONS** for final publication review, on three conditions that only the
owner can meet: choose the commit identity for the submission repository, decide fixture permission (the public
copy is prepared without fixture transcriptions either way), and deploy and push the changes. Nothing has been
pushed, deployed or made public. The limitations are listed in [Limitations](#limitations).

## State

| | |
|---|---|
| Deployed application | `16818a3` (unchanged; none of this work is deployed) |
| Development repository | private, `main` = `origin/main` = `d6a6039`. This work is **uncommitted** in the working tree for review: 22 files changed, 10 new files (two of them screenshots) and the curated experiment copy |
| Audit | branch `codex/final-audit` at `66baac0`, worktree untouched. Its report is copied here as [final-audit.md](final-audit.md) |
| Retrieval experiment | the original detached worktree and its untracked folder are untouched. A curated copy is in `evaluation/retrieval-experiment/` |
| Submission candidate | a separate local directory, `Practice-Desk-Submission`, beside the development checkout: a fresh `git init` from the sanitized tree, **no commit**, see [Candidate](#submission-candidate) |

## Audit findings

| Finding | Severity | Disposition | Still blocks? |
|---|---|---|---|
| Public repository required | P1 | Sanitized candidate prepared locally; publication is the owner's step | Owner action only |
| Personal mailbox in 128 identity fields | P1 | New history in a separate directory, no `.git` copied; the commit identity is the owner's choice | Owner action only |
| `conflict` status never set | P2 | Implemented | No |
| Demo guide concurrency sequence | P2 | Rewritten and run locally | No |
| Upload control before hydration | P2 | Fixed and tested in a browser | No |
| Blank `GEMINI_API_KEY` broke startup | P2 | Fixed and tested | No |
| Fixture permission | P2 | Public candidate excludes transcriptions and fixture images; permission still undecided | Owner decision, not a blocker for the candidate |
| Scorer gaps | P3 | Fixed, evaluation rerun | No |
| HLD diagram, quota denominator, PDF-form wording | P3 | Fixed | No |
| Page image `private, max-age=300` (accepted) | — | Tightened to `private, no-store` | No |
| Concurrency 8/10, handwriting 8/9, "could not verify" wording (accepted) | — | Unchanged and still reported as is | No |

### P1 · Public repository

- **Reproduction.** The brief asks for a public repository; the development repository is private.
- **Fix.** A sanitized candidate is ready locally ([Candidate](#submission-candidate)). The development repository stays
  private and its history is not rewritten.
- **Verification.** Contents, exclusions and scans below.
- **Owner action.** Create the public repository `Practice-Desk-Submission`, commit and push the candidate.

### P1 · Personal mailbox in commit metadata

- **Reproduction.** `git log d6a6039 --format='%ae%n%ce'` gives the same personal mailbox in all 128 fields. The
  address is not repeated in this report.
- **Strategy.** The candidate is a new repository initialised from the sanitized working tree; no `.git` directory,
  ref or object was copied. It has no commit yet, so no identity is recorded. No GitHub noreply address was
  invented. The owner commits with a noreply address shown on their own GitHub email settings page (it has the form
  `<id>+<username>@users.noreply.github.com`) or another identity they approve, after enabling "Keep my email
  addresses private". Commit messages are new and carry no AI attribution.
- **Not done, by instruction.** The existing history was not rewritten, no force-push, no branch deleted, nothing
  made public.

### P2 · Conflicting sources

- **Reproduction.** Two statements identical apart from their values gave `answered` with one or both, unlabelled.
- **Fix.** `src/lib/answers/grounding.ts`: two eligible sentences from different evidence items are comparable when
  they are identical once their numbers are masked (so the same subject, qualifiers, trigger, direction and unit)
  and sit under the same heading. With no stated precedence or amendment in either, and no clause saying it
  overrides one of them, the status is `conflict` and both sentences are shown with their citations, even when the
  model chose only one. The interface says "These sources disagree. Both are shown; neither is treated as the
  answer." `ANSWER_VERSION` is now `source-bound-4`, so earlier cached answers are withheld.
- **Not conflicts (tested).** A qualified exception ("For hazardous cargo, … 3 days"), a different unit (business vs
  calendar days), a different heading, a stated amendment ("replaces clause 4"), and several GSTINs under one name.
- **Limitation.** Only near-identical statements are compared. A disagreement worded differently stays visible as
  evidence but is not labelled.

### P2 · Demo guide

- **Fix.** [Demo guide](../submission/demo-guide.md#d-recovery-and-concurrency-3-min) section D now follows the requested
  order in Document Intake: a selectable-text invoice to Ready, a question, a scan uploaded, the same question while
  it processes, a question about the scan once Ready, deduplication, a damaged file. It explains that timing and
  provider availability vary, uses separate signed-in sessions per client, links the timeout and recovery tests
  (`tests/integration/jobs.test.ts` lines 105–153), and keeps Phase 6's 8/10 result and its explanations.
- <a id="demo-sequence"></a>**Verification.** Run on the disposable local stack with replayed OCR (the scan held for
  20 s) and the stub chat model: 5/5 checks. The invoice answered "seller · Northbay Supplies"; asked again while the
  scan processed, it answered with `processing: 1`; after Ready the scan answered "seller · Quartz Paper Co."; the
  renamed copy gave "Already here as …" with no new row; the damaged file failed with "This PDF is damaged…" while
  the others still answered.
- **Change found by running it.** "Who issued invoice …?" is withheld by the existing rule that a name is given only
  for a role the question asks about, so the guide now asks "Who is the seller on invoice …?" and says why.
- **Limitation.** Not run on production. The stub chooses the seller fact; a real model's choice was not exercised.

### P2 · Upload control before hydration

- **Reproduction.** Before the page's script ran, "Browse files" looked enabled and did nothing.
- **Fix.** `src/components/app/document-manager.tsx`: until the page is interactive the button is disabled with
  `aria-busy`, and the help text reads "Getting uploads ready…". A selection made at the moment the page becomes
  interactive opens the upload session itself instead of being dropped. Cancellation on client switch and the
  `gone` handling are unchanged.
- **Verification (Chromium, local stack, 5/5).** With JavaScript off, the server-rendered button is disabled and
  says it is getting ready; once interactive it is enabled; the first file chosen through the real file chooser
  reaches Ready; a dropped file reaches Ready; switching client while a signed upload is held stores nothing and
  shows nothing in the new client. Duplicate and normal upload were covered by the demo run.

### P2 · Blank `GEMINI_API_KEY`

- **Reproduction.** `GEMINI_API_KEY=` (as in `.env.example`) failed validation, so health returned 503.
- **Fix.** `src/lib/env.server.ts`: blank optional values (`GEMINI_API_KEY`, `GEMINI_MODEL`, `JOB_RUNNER_SECRET`)
  count as absent. A key that is set must still be at least 20 characters; the error names the variable, never its
  value. README and `.env.example` describe model-free operation.
- **Verification.** Unit tests (`tests/unit/env.test.ts`, 3). The same production build served with a blank key
  (5/5): health 200; a synthetic digital PDF reached Ready; a scan failed with "Reading scans isn't set up correctly
  on the server"; chat returned `unavailable: provider` with the ranked evidence and no answer; no server secret in
  the page, and the local secret key is in none of the 34 files under `.next/static`. The integration files below
  also ran with a blank key.

### P2 · Fixture permission

See [Fixture disposition](#fixture-disposition). The candidate leaves out the register transcription, saved OCR,
fixture-page and fixture-clause screenshots and the experiment's datasets. The development repository keeps all of
it.

### P3 · Scorer

- **Reproduction.** One expected row with two read scored 1/1; a value in a cell printed blank was skipped; a snippet
  was found across joined pages; the offline test asserted only outcomes.
- **Fix.** `evaluation/score.ts`: missing and extra rows both count against rows (2 read where 1 is printed is 0/1);
  every extra register row is a failed row; `""` is a cell printed blank and must be read blank, `null` is not
  checked (the two cells previously marked `""` as "not checked" are now `null`, so no truth changed); a row not
  found fails all its cells; invoice rows are looked up on their printed page where `pages` is given; snippets must
  sit within one page, and on multi-page files each names its page. Pages were read from the fixture files
  themselves (PDF text layer and the scans by eye), not from the extraction. `evaluation/offline.test.ts` now asserts
  every measure, with handwriting allowed one miss.
- **Verification.** `tests/unit/eval-score.test.ts` (6) reproduces each probe. The saved-OCR evaluation, rerun:

| Measure | Corrected scorer | Earlier scorer |
|---|---|---|
| Outcomes | 15/15 | 15/15 |
| Fields | 69/69 | 69/69 |
| Rows | 318/318 | 318/318 |
| Table cells | 502/502 | 502/502 |
| Register rows | 173/173 | 173/173 |
| Snippets | 29/29 | 29/29 |
| Handwriting | 8/9 | 8/9 |
| Expected warnings / unexpected | 14/14 / 0 | 14/14 / 0 |

  The totals did not change: the stricter checks found no hidden error in this sample. That is not a claim of 100%
  accuracy: only the listed values are checked, and handwriting remains 8/9. The live results (`live.md`, 446 cells)
  are from the earlier scorer and are labelled so.

### P3 · HLD, quota and PDF forms

- HLD system diagram now shows the firm boundary, the client workspace boundary and the hidden reading becoming the
  searchable published generation in `publish_document`'s one transaction.
- Quota: about 38,000 calls a day is about 127 times this release's cap of 300 a day, or about 75 times the
  provider's free allowance of 500.
- Forms (HLD, README, matrix): visible text and text and choice field values are read; ticked boxes, radio buttons
  and note annotations go to the model as pictures; fields are not kept as named fields. The stale LLD rows for
  `unread_content` and `vision_not_available`, codes the code no longer uses, were removed.

### Page images (accepted finding, tightened)

`private, no-store` with `Vary: Cookie`; access and generation checks unchanged. Unit test
(`tests/unit/page-image-route.test.ts`) and the integration upload test assert the header; on the local server the
owner got 200 with `private, no-store`, a superseded generation 404, another firm 404, signed out 401. An image a
browser already displayed or saved cannot be withdrawn by this.

## Retrieval experiment: grounding findings

The experiment found answers that passed source verification but did not answer the question. A new
`src/lib/answers/compatibility.ts` adds narrow checks that use general language only (no fixture names, amounts,
GSTINs or expected answers):

| Case in the experiment | Before | Check that now applies | Now |
|---|---|---|---|
| G12: general 30-day clause for a cold-chain question, when §13.2 says it overrides Section 01 | accepted | Explicit override: another clause of the same document overrides this section, and its own qualifiers are in the question | refused |
| G13: invoice-dispute interval for a shipment claim | accepted | Subject: the question's subject words must be in the sentence or its heading | refused |
| U04: another party's GSTIN for "Pine Studio's GSTIN" | accepted | Named identifier: the identifier's party must match the name asked about | refused |
| U02: supplier name for a bank-account question | accepted | A name answers only who / which party / name questions | refused |
| U07: buyer name for a revenue question | accepted | Same | refused |
| G10: "… does not waive a pending remedy request." | refused | Negated statements are citable (instructions such as "do not" still are not) | answered |
| U01: deadline offered for a penalty-amount question | accepted (dense) | Answer type: an amount question needs an amount | refused |
| P01: paraphrased cold-chain question | refused | Subject through the related-term list | answered |
| G01: seller fact for a manufacturer question | `item_not_found` (harness) | Existing role rule | refused |
| C11 | refused despite evidence | not re-run | unknown |

A general question still gets the general rule; the specific rule with its "overrides" sentence, the live demo
questions and the Meridian and Juniper role questions still answer. These were confirmed by a scratch replay of the
experiment's cases on its local fixture corpus (17/17 as intended), which is not committed because it uses fixture
text. The committed tests use synthetic wording only.

**Limitations.** These are sentence-shape rules, not an entailment engine. A question that shares no subject word
with the source falls back to the earlier word-overlap check. Relationships the documents do not state are never
inferred. A refused selection leaves the ranked evidence on screen, shows "could not verify", and caches no
answer (tested in `chat-compatibility.test.ts`).

**Architecture.** BM25 stays. Verified from `aggregate-results.json` and `performance.json`: complete evidence on 55
held-out questions was 40 (72.7%) for BM25, 41 (74.5%; the report's 0.746 is a double rounding of 0.7455) for dense
and 46 (83.6%) for hybrid, +10.9 points; warm p50 55 ms for BM25 and 190 ms for hybrid. Dense-only is rejected;
hybrid is recorded in the HLD as the measured next step. No pgvector, embedding dependency, vector migration or
backfill was added. Because these results shaped the grounding checks, the held-out set is now a regression set.

## Tests

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run lint` | Pass, 0 warnings |
| `npm test` (unit) | 24 files; 213 passed, 1 skipped (the opt-in fixture database suite, run separately below). 34 new tests: compatibility and conflict 23, environment 3, page image 2, scorer 6. The 11 earlier grounding regressions pass unchanged |
| Fixture database suite (`chat-fixtures.test.ts`) | Pass, on a throwaway `phase4_remediation` database in the local Docker stack, dropped afterwards |
| `npm run build` | Pass |
| `npm run eval` (saved OCR) | Pass, figures above; also checked with saved answers withheld: scans are listed as not replayed |
| Integration on the local stack, blank model key: `app`, `uploads`, `database`, `scheduler` | 81 passed, 6 skipped (live scheduler tests need a deployment) |
| `jobs.test.ts` (queue, timeout, recovery) | **Not run locally**: another local server may share that database, and the project rule keeps queue tests off a database a worker uses. Runs in CI |
| Browser: upload readiness 5/5, demo sequence 5/5, model-free 5/5, page image 4/4 | Pass |
| Live Gemini, hosted database, production | Not used |

## Submission candidate

The `Practice-Desk-Submission` directory beside the development checkout, built by a script from `git ls-files -co --exclude-standard` of the
development working tree (so ignored files such as `.env.local`, `.demo-credentials*`, `.vercel` and `.next` are never
read), with `git init` and no commit.

- **334 files**, about 6 MB, this report included; 40 binary files (UI screenshots of fictional accounts, two synthetic screenshots,
  experiment charts, fonts, a generated password-protected test PDF).
- **Left out:** `evaluation/answers/` (7 saved transcriptions of fixture scans) and 8 screenshots that reproduce a
  fixture page or a whole fixture clause (`05-document-inspector`, `06-evidence-chat`, `inspector-*`, `chat-*`;
  listed in `docs/reports/phase-5-screenshots/WITHHELD.md`).
- **Replaced:** `evaluation/register-rows.ts` with an empty stub and instructions to generate it from one's own
  copy; the owner's full name in two design mock-ups with "Practice Owner"; a local home-directory path in the Phase 5
  report.
- **Scans** over every file, by pattern name only: personal mailbox domains, home and project paths, the owner's
  surname, Google, Supabase and GitHub keys, JWTs, private keys, database URLs with passwords and invite tokens. One
  match outside this report: the audit's PowerShell counting command contains a mailbox-domain wildcard, not an
  address. This report matches only where it describes these scans.
- **Kept and worth the owner's attention:** the owner's first name and GitHub username appear in the design notes,
  reports and links, as the author of the work.
- A SHA-256 manifest of every file was written outside the repository at build time.

## Fixture disposition

No permission to redistribute the fixture pack has been established. Its README calls the documents fictional,
which is not a licence.

| Material | Development repository | Public candidate |
|---|---|---|
| `evaluation/register-rows.ts` (all 173 register rows) | kept | stub; regenerate with `register-truth.mjs` |
| `evaluation/answers/` (saved OCR of 7 scans) | kept | left out; `npm run eval` scores the digital files and lists the rest |
| `evaluation/expected.ts` (header values, two tables, short snippets) | kept | kept: a person's selective reading, needed to score |
| Fixture-page and fixture-clause screenshots (8) | kept | left out; synthetic screenshots in the README |
| Other screenshots (file names, counts, fictional accounts) | kept | kept |
| Experiment questions, judgments, authoring script, raw rankings | not in the repository | left out of the curated copy |
| Experiment per-question metrics, aggregate results, reports, charts | not in the repository | kept (ids and scores; a few short names, identifiers and phrases in the analysis) |
| `tests/unit/chat-fixtures.test.ts` and the demo guide (questions, names, short values) | kept | kept |

Ground truth was not regenerated from extraction output. If the owner obtains permission, the left-out files can
be added back unchanged from the development repository.

## Proposed public repository

The candidate above, committed as one initial commit by the owner. It contains the application, migrations, tests,
the evaluation code with `expected.ts`, HLD, LLD, the submission documents, the reports including the final audit and
this report, the synthetic screenshots and the curated retrieval experiment. The README links the demo guide, the
matrix, the evaluation, the audit, this report and the experiment, and keeps the AI tool disclosure.

## Deployment requirements

Runtime behaviour changed (answer checks and conflicts, upload readiness, blank-key handling, image caching), so
the deployed app (`16818a3`) does not yet have these fixes. No migration was added. After review:

1. Commit to the development `main` and push; CI runs every test, including the queue tests.
2. Deploy with `npx --yes vercel@69.2.0 deploy --prod --yes`. `evaluation/` and `tests/` stay out of the deployment.
3. Check `/api/health`, upload a file, ask one cited question, and confirm a page image returns
   `Cache-Control: private, no-store`. Older cached answers are withheld automatically (`source-bound-4`).

## Owner actions

1. Review the uncommitted changes in the development repository and commit them.
2. Push and deploy (above).
3. Decide fixture permission. Without it, publish the candidate as it is.
4. In GitHub email settings, turn on "Keep my email addresses private" and copy the noreply address shown there.
5. In the `Practice-Desk-Submission` directory: set `user.name` and that `user.email` for this repository only, make
   one commit, check `git log --format='%an %ae %cn %ce'`, then create the public repository and push.
6. Record the submission commit in the requirements matrix and the submission form, beside the deployed commit.

## Limitations

- The compatibility and conflict rules are narrow sentence-shape checks; differently worded disagreements are not
  labelled, and an unusual phrasing can still be withheld.
- The demo, upload and model-free runs used a local stack with replayed OCR and a stub chat model; none was repeated
  on production.
- Queue and recovery tests were left to CI in this run.
- Handwriting remains 8/9 on saved answers and varies on live calls.
- Concurrency evidence remains Phase 6's 8/10 with its explanations, plus the local demo run above.
- The public candidate's `npm run eval` cannot replay the scans without the withheld answers.
