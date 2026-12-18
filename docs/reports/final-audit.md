# Practice Desk final independent submission audit

> **Later:** the findings below were addressed in the [final remediation](final-remediation.md) and [Phase 7](phase-7-competitive-hardening.md). This audit's text and results are kept as written.

**Verdict: HOLD — RELEASE BLOCKERS FOUND.**

The app passed the targeted checks listed below. The submission still needs a public repository and an exact public release reference. The current history contains a personal mailbox in commit metadata. Resolve the mailbox exposure before changing visibility. Review publication permission for the tracked fixture transcriptions at the same time. No application change, push, merge, deploy, visibility change, or hosted Supabase write was made.

## Release baseline

| Item | Evidence |
| --- | --- |
| Audited source and current remote main | `d6a6039d2e7987c16db3ff1c25cf16b2146b195b`. Live `git ls-remote origin` returned this SHA for HEAD and the only advertised branch, `main`. Local `main` and `origin/main` agreed at audit start. |
| Repository and CI | GitHub reports `PRIVATE` and default branch `main`. Run [50041550737](https://github.com/prachi7104/Practice-Desk/actions/runs/50041550737) completed successfully at that SHA, with both `checks` and `security` green. |
| Released app | Phase 5/6 deployment record identifies `16818a3e2ff8c733dad81a5167c73dcdc6652f7a`. `git diff --name-status faa4dc4..bfa93a1` showed documentation, report screenshots, and a single integration-test change. No runtime source or migration changed in that range. Read-only HTTPS probes of [landing](https://practice-desk-sable.vercel.app/), [sign-in](https://practice-desk-sable.vercel.app/signin) and [health](https://practice-desk-sable.vercel.app/api/health) each returned 200. The live deployment SHA was not exposed by those probes. |
| Database | Phase 6 records hosted migrations through `20261218080000_chat_helpers_definer.sql`. All 18 migrations applied from empty locally. The hosted migration catalogue was not queried. |
| Isolation | Fresh attached worktree `codex/final-audit`, initially at the audited SHA. The fresh Docker project `practice-desk-final-audit` used local API port 58421 and PostgreSQL port 58422. The earlier Phase 5 stack was left alone. No live Gemini key or request was used. |

The supplied submission deadline is Friday, 18 December 2026 at 18:00 IST.

The review used the original four-page UBI SDE assignment PDF, original fixture ZIP and README, project README, HLD, LLD, requirements matrix, demo guide, submission evaluation, and the applicable implementation, review, integration and Phase 6 reports. Historical evidence is identified separately from checks run for this audit.

## 1. Must fix before submission

### P1 · Public repository required

- **Location and reproduction.** Original assignment p. 4 and [requirements matrix](../submission/requirements-matrix.md), lines 4–5 and 82. Run `gh repo view prachi7104/Practice-Desk --json visibility,defaultBranchRef`. Compare with the brief’s submission section.
- **Observed and expected.** GitHub returned `PRIVATE`. The matrix marks the final repository/delivery item Met and names an earlier commit. The brief requires a public repository URL and exact SHA or tag.
- **Impact and remediation.** A private URL fails the submission requirement. After release-safety clearance, the owner should make the repository public, validate the URL and exact chosen SHA while signed out, and put the temporary reviewer credentials in the private submission channel. Record the repository SHA and runtime SHA separately.
- **Submission blocked.** Yes, until the public URL and reference are in place. This is an owner action at submission time.

### P1 · Personal mailbox in publicly reachable commit metadata

- **Location and reproduction.** Git author and committer headers on all 64 commits reachable from `bfa93a1`. The personal-data row in [Phase 6 report](phase-6-submission-preparation.md#security-preflight), line 115, misses those headers. Count without echoing the address with PowerShell: `git log bfa93a1 --format='%ae%n%ce' | Where-Object { $_ -like '*@gmail.com' } | Measure-Object`.
- **Observed and expected.** All 128 fields contain the same Gmail mailbox. No commercial-mailbox string was found in the scanned text blobs. The brief asks that personal or confidential data stay out of the repository, demo and logs. Publishing the current graph exposes the address, including in commit views and clones.
- **Impact and remediation.** Clear the identity intended for publication with the owner and the brief’s privacy constraint. If the mailbox must stay private, publish sanitized commit history or an independently generated snapshot with neutral or GitHub noreply metadata, then update and verify the exact public submission reference. Setting the address for future commits alone leaves the 64 historical commits exposed.
- **Submission blocked.** Yes, for publication of the current graph pending this disposition. No history was rewritten during the audit.

## 2. Small improvements worth completing if time permits

### P2 · Comparable conflicting sources can produce an ordinary answer

- **Location and reproduction.** `src/lib/answers/grounding.ts:39–48,61–69`, `src/lib/chat/workflow.ts:35–55`, `src/components/chat/answer.tsx:9–15,81–84`. Run `runChat` with Ready evidence from separate PDFs containing “The claim deadline is 14 calendar days after delivery.” and the same sentence with 21 days. Use a deterministic selector that picks first one, then both.
- **Observed and expected.** Both probes returned `answered` and populated the answer cache. The first rendered only the 14-day claim while retaining two evidence entries. The other rendered both with no conflict label. The assignment asks the app to surface conflicting evidence. Mallowleaf’s eight GSTINs are distinct registrations under one name, so they justify ambiguity. Cedar §13.2 explicitly overrides the 30-day standard for delayed temperature-controlled shipments, and the notice disclaims setting a deadline. Those sources have different scopes or explicit precedence.
- **Impact and remediation.** A reviewer can miss a genuinely competing rule. Deterministically label conflict only for two distinct cited, source-eligible rule excerpts with matching subject, qualifiers, event, direction, and unit, and otherwise identical normalized wording except for the value. Display both quotes and citation links. Exclude explicit amendments and differing qualifiers. Treat multiple identifiers as ambiguity, and bump the answer cache version if output changes. Use the existing `conflict` status and focused tests.
- **Submission blocked.** No. The requirement is partial, and evidence browsing and ambiguity safeguards are already present.

### P2 · Demo steps omit prerequisites and a successful recovery

- **Location and reproduction.** `docs/submission/demo-guide.md:12,29–32,45–60,88–100`, original brief p. 2–3. Start with the stated empty Document Intake, then follow D as written. Compare A and B with the brief’s upload and separate-session items.
- **Observed and expected.** A opens a preloaded selectable invoice. D gives no Ready baseline and suggests a digital upload that may finish before the concurrent question. B switches clients in one session. D proves a permanent failure and points to Retry without showing successful recovery.
- **Impact and remediation.** A reviewer can miss the required behavior despite the implementation. Upload and await `04_OCR_And_Recovery/01_text_invoice.pdf` in Document Intake, then open it. In a second tab ask a known question on that Ready file while a distinct multipage scanned input such as Juniper’s `02_timber_handwritten_scan.pdf` is Processing. Ask for the new file’s distinctive fact after it is Ready. Use separate sessions for Juniper and Meridian. Link the disposable timeout/checkpoint recovery assertion in `tests/integration/jobs.test.ts:118–153` for a repeatable successful retry. Preserve the Phase 6 8/10 record.
- **Submission blocked.** No. Correct the guide before recording the demo if time permits.

### P2 · First file selection can be dropped before upload initialization

- **Location and reproduction.** `src/components/app/document-manager.tsx:32,35,62–66,170–175,199–204`; previous reproduction in `docs/reports/phase-5-integration.md:46–47`. With a slow first load, choose or drop a file as soon as the controls accept interaction, before upload-session setup.
- **Observed and expected.** The handler can return while its session is still null and the chooser clears the selected file. A ready control should start the upload or make the pending state visible.
- **Impact and remediation.** The user may have to select the file again with no feedback. Disable Browse and drop until initialization succeeds, or queue the selection until ready. In local Chromium with nine Next JavaScript requests held, Browse appeared enabled but opened no chooser. The same click worked after the scripts were released.
- **Submission blocked.** No.

### P2 · Blank optional Gemini entry prevents a model-free local start

- **Location and reproduction.** `README.md:30,45`, `.env.example:13`, `src/lib/env.server.ts:8,15–18`, `src/lib/supabase/admin.ts:12–13`, `src/app/api/health/route.ts:8–14`. Start against a healthy loopback Supabase with a valid Supabase server key and leave `GEMINI_API_KEY=` as shown in the sample. Request `/api/health` or initialize the local job suite.
- **Observed and expected.** Health returned 503 and the job suite stopped during module initialization citing the invalid environment variable. An unset key is supported, while the empty value fails the entire server schema. Removing the entry and restarting restored health to 200 without configuring a model. Digital document and privileged Supabase paths should work with the sample’s model-free setup.
- **Impact and remediation.** A reviewer following the sample can mistake a configuration mismatch for a database failure. Comment out the template entry and document the unset behavior, or treat blank and whitespace-only values as absent before validating. A configured provider needs no change.
- **Submission blocked.** No. The production health probe returned 200, and the local workaround is simply to omit the variable.

### P2 · Publication permission for reproduced fixture content is unverified

- **Location and reproduction.** `evaluation/register-rows.ts:1–3`, `evaluation/answers/`, and `docs/reports/phase-5-screenshots/05-document-inspector.png`. Compare the generated full-register table, saved OCR and inspector screenshots with the supplied archive and p. 3–4 of the original brief.
- **Observed and expected.** The ZIP calls its contents fictional and its identifiers deliberately invalid. The tracked content reproduces fixture values and excerpts, including the 173-row transcription. No explicit redistribution permission was found in the brief or ZIP README. The source ZIP and supplied fixture PDFs are absent from reachable Git history.
- **Impact and remediation.** The provenance of the material is established. Permission scope for public verbatim derivatives remains unverified. Confirm with UBI that submitted public repositories can include the transcriptions and excerpts, or keep those artifacts private and generate the evaluation from the reviewer’s own fixture copy and approved synthetic examples.
- **Submission blocked.** No independent blocker established from the available terms. Confirm or replace the affected material as part of the owner’s public-release review.

### P3 · Evaluation descriptions exceed specific scorer checks

- **Location and reproduction.** `evaluation/score.ts:53–85,93–103`, `evaluation/offline.test.ts:52`, `docs/submission/evaluation.md:24–25`, `evaluation/README.md:20–24`. In a deterministic scorer probe, give it one expected row, two extracted rows, a value in an expected-empty cell, and an expected snippet on the wrong page.
- **Observed and expected.** It reported 1/1 rows, 2/2 counted cells and 1/1 snippets, with the extra-row count in the misses text. Some invoice row lookup ignores page, expected-empty cells are skipped, and snippets search concatenated pages. The detailed scores should describe what the implementation checks. The 502-cell headline already correctly describes its bounded sample.
- **Impact and remediation.** A green offline test does not gate all detailed metrics. Specify which checks key on page and nonempty cells, and assert exact cardinality and critical measures with explicit handwriting tolerance.
- **Submission blocked.** No.

### P3 · HLD diagram and PDF-form notes need precise wording

- **Location and reproduction.** `HLD/README.md:8–19,156,215`, `LLD/README.md:225`, `README.md:116`, `docs/submission/requirements-matrix.md:91`. Compare brief p. 4, the runtime cap in `supabase/migrations/20261218020000_model_calls.sql:26`, and the annotation reader in `src/lib/processing/pdf.ts:126–135`.
- **Observed and expected.** The HLD describes tenant boundaries and indexing in prose, but its system diagram lacks explicit firm/client scope and a publication-to-index edge. Its 75× quota comparison implies a roughly 500-call denominator, while the prototype enforces 300 calls/day. The form limitation says fields are unread; visible text and choice values are read.
- **Impact and remediation.** Reviewers must reconcile implementation and documentation. Annotate workspace boundaries and indexing in the existing diagram, identify the quota denominator or use approximately 127× the release cap for the stated load, and narrow the form limitation to handling the release does not implement.
- **Submission blocked.** No.

## 3. Accepted limitations

### P3 · Previously fetched page images can remain fresh briefly

- **Location and reproduction.** `src/app/api/documents/[documentId]/pages/[page]/image/route.ts:10,19`. Inspect its authorization and response cache policy.
- **Observed and expected.** The server rechecks authorization on a fresh request. A previously fetched JPEG can remain fresh for up to 300 seconds in the same browser cache for the same cookie. Cache entries are private and vary by cookie. If immediate browser revalidation is required, the response should be `private, no-store`.
- **Impact and remediation.** The residual is limited to a browser that previously fetched the image. Existing original links expire within 60 seconds. Tighten the image cache policy if immediate revalidation is required.
- **Submission blocked.** No.

### P3 · Concurrency retry and conservative answer reuse

- **Location and reproduction.** `docs/reports/phase-6-submission-preparation.md:59–81`, `src/lib/chat/workflow.ts:21–30,53–60`, `src/app/api/workspaces/[workspaceId]/chat/route.ts:17–24`, `supabase/migrations/20261218040000_retrieval.sql:3–23`, `supabase/migrations/20261218050000_chat.sql:52–56,70–84`. Inspect the snapshot comparison and repeat-question cache condition. Use the race and reuse workflow tests with deterministic responses. Two additional scratch assertions reproduced snapshot rejection and retrieval-only reuse with a Failed file.
- **Observed and expected.** Phase 6 remains **8/10 across two runs**. Cedar’s own upload changed status during its first answer, causing `409 index_changed`. In the separate cross-firm run, Cedar answered while Juniper processed. The other failed assertion expected complete answer reuse while Cedar held a Failed file. The workflow can reuse retrieval for the same snapshot, but regenerates the answer unless all scoped documents are Ready.
- **Impact and remediation.** A concurrent update to the queried workspace can require a second question. A Failed file reduces answer reuse, with the current coverage still shown. These are consistent with the implemented safeguards. Clarify the test names and demo setup if touched.
- **Submission blocked.** No.

### P3 · Saved OCR misses one handwritten note

- **Location and reproduction.** `evaluation/results/offline.md:33,41`. Replay the saved OCR for `timber_invoice_handwritten_page.png` and compare it with the note on the source image.
- **Observed and expected.** The result read “hold for pages view” where the fixture reads “hold for review.” Handwriting scored 8/9, with uncertainty retained. The intended result is the faithful note or an explicit unreadable indication.
- **Impact and remediation.** This field requires human review. Keep the visible uncertainty and the fixture check. A future OCR change can be tested against the same saved source.
- **Submission blocked.** No.

### P3 · Unverified evidence uses different wording from no hits

- **Location and reproduction.** `src/lib/chat/workflow.ts:35–53`, `src/components/chat/answer.tsx:9–25,37–44`. Compare an unrelated question with a scoped question that retrieves passages but yields no valid selection from a deterministic model stub.
- **Observed and expected.** The UI uses “Not found in the indexed documents” when complete retrieval yields no evidence. It offers “We could not verify” and the evidence when selection fails. This partly meets the exact brief wording across all unanswered cases.
- **Impact and remediation.** The distinction gives reviewers useful evidence and avoids claiming no passage was found. A guide or evaluator note can name both cases.
- **Submission blocked.** No.

## Checks run and evidence boundaries

| Check | Result |
| --- | --- |
| Offline unit suite, `vitest run --project unit --exclude '**/chat-mutations.test.ts'` | 176 passed, 0 failed, 1 skipped opt-in fixture test in this invocation. The mutational suite was excluded. Independent security rerun of four suites passed 39/39 and overlaps the 176. |
| Saved-OCR extraction, `npm run eval` with the supplied fixture pack | 1 passed, 0 failed. 15/15 expected outcomes, 14/14 types, 69/69 fields, 318/318 rows, 9/9 sums, 502/502 selected nonempty cells, 173/173 whole register rows, 29/29 snippets, 8/9 handwriting, 14/14 expected warnings and 0 unexpected review warning codes. Seven saved responses, zero network model calls. |
| Real-fixture PostgreSQL, `npm test -- tests/unit/chat-fixtures.test.ts` | 1 passed, 0 failed. Nine source fixtures, real extraction and PostgreSQL retrieval with saved OCR. Scratch harness guard allowed only the new disposable `localhost:58422/postgres` database because pg_cron is tied to the default database. Native PostgreSQL 17 client. Five Cedar queries ranked the intended clause first or second. Measured RPC calls including local client startup were 118–240 ms. Verified access, snapshot/cache behavior, history, rankings, evidence scope and invalidation as asserted in the suite. |
| Phase 6 safeguards, scratch workflow assertions | 2 passed, 0 failed. Failed-file scope reuses retrieval but regenerates a verified answer without saving it to answer cache. A rejected snapshot aborts the answer commit. Coverage complements the local SQL snapshot tests and source review. |
| Other deterministic audit probes | Both conflict variants and the scorer probe reproduced the observations above. Direct financial samples and the missing-versus-printed-zero probe matched the reader and source. |
| Local default production build and browser bundle | Build and TypeScript passed after copying installed dependencies into the scratch root, because Turbopack cannot resolve the external dependency junction. The initial junction builds failed as a local harness issue. Browser-bundle check passed: the disposable service-role key was absent from `.next/static`. |
| Database and Storage access | 6 passed, 0 test failures. Covered cross-firm and unassigned reads, privilege catalogue, service-role table grants, named privileged functions and private Storage. The paired job suite in the first invocation failed to initialize with the blank optional Gemini entry, as documented above. |
| Local app, uploads, leases and scheduler predicate | 26 passed, 0 failed, 50 outside the name filter. Ran the existing `jobs.test.ts`, `app.test.ts` and `uploads.test.ts` cases selected for queue caps and fairness, lease fencing, retry and transaction boundaries, status during processing, upload scope and parallel deduplication, signed source lifetime, invites, demotion, CSP and access revocation. The production build ran only on 127.0.0.1. |
| Chromium at 390 and 1280 px | All seven screens ran locally. Public checks 4/4, authenticated dry smoke 7/7, hydration characterization 2/2 (reproduced finding), upload/inspector/provider-fallback/switch suite 6/7 and targeted chat-switch rerun 3/3. The first chat-switch harness timed out before its click; the rerun verified a held POST and clean workspace switch. A browser upload reached Ready, the inspector loaded its preview and export control, actual missing-provider mode retained openable ranked citations, and a held signed PUT was cancelled on workspace switch. Visible focus and keyboard/mobile navigation were sampled. Controlled cancellations verify client state only. |
| Documentation and release | 46/46 relative links and anchors passed in the six submission/design documents. Release scan below. No authenticated hosted smoke or hosted scheduler run. |

The audit did not sign in to production as the demo admin or client, check hosted migration bookkeeping, run live OCR/chat, replay the full historical mutation program, exercise the live scheduler, rerun the superseded-citation browser flow end to end, or upload 50 real files. The previous signed-in production and 8/10 concurrency observations are reported evidence. Separate fresh local checks above confirm underlying behavior.

### Public release scan

Scanned 446 unique NUL-free reachable blobs across local refs (64 reachable commits, same count as remote main) for provider and GitHub tokens, JWTs, private keys, credential-style assignments, authenticated DB URLs, invite URLs and common personal mailbox domains. Reviewed all eight matches: four variants of a sample `.env.example` entry and four CI placeholder variants. No real secret identified by the scan. Scanned the 64 reachable commit messages for secret patterns with zero candidates, then counted identity fields separately. Inventoried 71 binary blobs and visually reviewed contact sheets of all 66 historical PNG versions. Pillow reported no ancillary metadata for these PNGs. Stock screens and local fictional accounts were visible. No password, live invite link or confidential screenshot was identified in that visual sample, which could miss small text. History contained one PDF, the project-generated password-protected test, plus locally bundled fonts and report images. Geist and Manrope each have a bundled SIL OFL file. No accidental build directory, HAR, tracked log, credential file, private key or fixture archive was found in the reachable paths. `git check-ignore` confirmed `.env.local`, demo credentials and checklist, Vercel metadata, Supabase temporary linkage, and Next build output are ignored.

## Rubric assessment

| Original rubric | Evidence and remaining gap |
| --- | --- |
| Document intelligence and extraction · 20% | Original fixtures replayed through the actual reader. Structured data covers digital, OCR and multi-page cases. Direct sample confirmed CT-205’s 24 merged rows, ₹273,802.48 calculated against ₹273,877.48 printed, p. 2 lines 37–39; QP-2026-031’s ₹3,240.00 against ₹3,250.00, p. 1 line 11; and credit note RM-071’s negative ₹1,782.00, ₹320.76 and ₹2,102.76. The ruled-PDF probe preserved absent price as null and printed zero as 0.00. Sampled OCR references resolved to the same stored lines and normalized approximate boxes. The remaining handwriting miss is identified. |
| Background processing, reliability and scale · 25% | Local tests and `supabase/migrations/20261217040000_jobs.sql:34–78,129–145` show serialized claims, two workers globally and one per firm, fairness, lease fencing, resumable retries and atomic publication. Ready-only indexing is constrained in the retrieval SQL. The HLD separates measured prototype limits from capacity assumptions for larger volume. Phase 6 concurrency evidence retains both failed assertions and why they happened. |
| Firm and client isolation · 20% | Guards in `src/lib/auth/guards.ts:53–83` cover the document/URL path, while RLS and scoped RPCs form the database boundary. Phase 5 aggregate reads use the signed-in client, firm ID and eligible workspace IDs in `src/lib/documents/overview.ts:9–32`. Migration 080000 switches `chat_snapshot`, `chat_scope`, `trim_chat` and `require_chat_snapshot` to SECURITY DEFINER, retaining empty search paths, private schema and revoked direct execution. Private Storage, short-lived source URLs, invite lifecycle and demotion guards were inspected. Pages use nonce CSP, deny object embedding, render untrusted strings as React text, and show page JPEGs. The history SQL scopes to actor/workspace and invalidates stale snapshots. |
| Retrieval and grounded answers · 15% | BM25, exact-role and identifier handling and parent headings are in `supabase/migrations/20261218040000_retrieval.sql` and `src/lib/retrieval/assemble.ts`. Real fixture SQL verified role-specific citations and Cedar §13.2 ranking first or second across five phrasings. Grounding checks constrain evidence IDs, dates, units, direction and negation. Unit tests cover deterministic provider/validation behavior including hostile source instructions and evidence fallback. Cache is scoped and snapshot-bound, and generation-pinned citation links reject superseded evidence. Explicit same-scope conflict signaling remains partial. |
| Deployment, documentation and evaluation · 20% | The three public routes responded and two green CI jobs match the audited remote SHA. Top-level HLD and LLD supply design, API payloads, processing sequence, observability, limits, and cost/scaling assumptions. README documents local setup and the actual AI/tool split. The evaluation has 16 repeatable checks and separates fixture replay, model and browser evidence. Demo documentation names two firms and separate workspaces. The public release requirements and demo-guide issues above are outstanding. |

No evaluator scores are inferred. The verdict is driven by the public submission prerequisite and commit-metadata exposure.
