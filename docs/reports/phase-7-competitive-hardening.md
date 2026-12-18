# Phase 7: competitive hardening, production verification and release

Date: 17–18 December 2026. This phase follows the [final remediation](final-remediation.md). Earlier results are
kept as recorded: Phase 6's local concurrency run (8/10 assertions, both failures being designed safeguards), the
remediation's local demo (5/5), and the fixture evaluations. New results are reported separately below, and each
is labelled as local, CI or production.

## Executive summary

- **Checkpoint.** The remediation was committed as `6848fd1` and pushed to the private repository. CI run
  50108375739 passed, including the 20 queue tests. The repository is private.
- **Unfamiliar documents.** A reproducible generator makes 7 original synthetic documents in layouts the reader
  was not built around, including a degraded scan. At first contact (blind) the reader got 21/32 fields, 41/42 rows,
  25/25 cells, 34/34 register rows and 9/9 text snippets. General fixes raised fields to 26/32. The scan got rows
  4/4, cells 16/16, both handwritten marks and all 3 expected warnings.
- **Retrieval benchmark.** 46 questions, in tuning, held-out and a later held-out set. Held-out recall@8 is 21/22.
  The benchmark found that the answer checks accepted 2 of 5 plausible wrong selections. After general fixes they
  accept **0/5** (and 0/3 on the later held-out set). BM25 is kept; the reasons, with numbers, are in the benchmark.
- **Answers from facts.** A question for one value of one named document is answered from extracted fields,
  through the same checks and with no model call. It works with no model key, with the quota spent, or with the
  model failing. In the benchmark it answered 6/37 answerable questions, with 0 wrong.
- **Processing health.** A database function, an API route and an overview panel show queue state, failures by
  stage, durations, model calls, reuse and latency. They are for a practice's owners and admins only, and cover
  that practice only. The integration tests include cross-practice, wrong-role and forged-id attacks.
- **Capacity.** On the local stack, 50 unique PDFs in one client were all Ready 21.7 s after upload began, and the
  51st was refused. This run exposed a ranking gap with many similar invoices; it is fixed and measured.
- **Production.** CI-verified commit `9b39f15` is deployed, and `/api/health` reports build `9b39f152f09a`. The three
  additive hosted migrations were applied with the owner's approval. The signed-in production checks (five
  accounts, the 14 concurrency steps and the real-model questions) are scripted. Run locally against real Gemini,
  they found three retrieval gaps, now fixed (see [Real-model release check](#real-model-release-check-local)),
  and then passed 29/30. They have **not yet been run on production**: they need the owner's logins, which I may
  not enter.

**Verdict: GO for the deployed release; HOLD on publication.** Two things wait for the owner: running the
signed-in release check on production, and supplying the GitHub noreply identity for the public candidate.

## Commits

| Commit | What | CI |
|---|---|---|
| `6848fd1` | Remediation checkpoint | 50108375739 success |
| `7b55902`, `490bcdd` | Unfamiliar-document generator, evaluation and general extraction fixes; the scan's recorded model answer | (pushed with `a73a1c3`) |
| `c2667d0` | Answers from facts; fact answers limited to the named document; answer version `source-bound-5` | |
| `6ad9251` | Retrieval and answer-check benchmark | |
| `fdd51d1` | Practice processing metrics, route, panel and tests | |
| `5e99eec` | Build commit in `/api/health` | |
| `a73a1c3` | Named-document ranking, `bm25-4`; capacity run | 50210878054 success |
| `b3b976d` | Release check script | superseded by the next run |
| `549ee7d` | Regenerated database types (formatting only) | 50212296464 success; deployed first |
| `d33a073` | Named document's requested roles kept in evidence; role and total vocabulary; `bm25-5`; migration `20261219030000` | |
| `6ff0a2e` | Release check reuses its practice across runs | |
| `9b39f15` | Real-model release check recorded | 50223533541 success; **deployed** |

Later commits change documentation only. The deployed application is `9b39f15`.

## 7B. Unfamiliar-document evaluation

**Existing:** the reader was measured only on the supplied fixture pack, which it had been tuned against.
**Weakness:** with no held-out documents, generalisation was unknown.
**Improvement:** `evaluation/unfamiliar/` contains a seeded generator for 7 documents: an unfamiliar digital
invoice, a degraded scan, a 3-page register, a 3-page agreement with a later exception, a credit note, and an
invoice plus certificate where seller, buyer and manufacturer are three companies. The ground truth is taken from
the generator's printed values, not from the application. The same scorer is used, and an integrity check
confirms every fact and passage is printed on the page it cites.

The [README](../../evaluation/unfamiliar/README.md) has the first-contact and after-fix tables. The fixes cover
general classes of documents only: GST "value of supply" as net, "credit amount" as a credit note's total, "issued
to" as buyer, a GST registration title variant, party names cut at sentence end and before a town, and negative
credit-note lines. The supplied-fixture evaluation is unchanged (15/15, 69/69, 502/502, 173/173).

**Limitations:** the same author wrote documents, truth and code. A two-column label/value certificate is not read
(0/4). The scan's invoice number and date, printed far right of their labels, are missed and left for review.

## 7C. Retrieval benchmark and architecture decision

**Existing:** BM25 in Postgres. The earlier offline experiment had 55 questions whose results informed later
rules, so it is a regression set, not a held-out one.
**Improvement:** `evaluation/retrieval/` holds 46 questions in tuning (9), held-out (27) and a second held-out set
(10). The second set was written after the first held-out run, which led to fixes, and before those fixes were
scored. The harness calls the real `chat_retrieve`, evidence assembly and answer checks as a named owner. It
measures rank, document and page, oracle acceptance, false acceptance on unanswerable questions, answers from
facts, latency, and cross-firm and forged-scope denials.

| Held-out (27) | First run | After answer-check fixes | After named-document ranking |
|---|---|---|---|
| Recall@1 / @3 / @5 / @8 | 13 / 17 / 18 / 20 of 22 | 13 / 17 / 19 / 21 | 13 / 17 / 19 / 21 |
| Correct selection accepted | 7/22 | 13/22 | 15/22 |
| Wrong selection accepted | **2/5** | **0/5** | **0/5** |
| Answered from facts / wrong | 3 / 0 | 3 / 0 | 4 / 0 |
| Median retrieval (local) | 24 ms | 20 ms | 20 ms |

**Decisions:**
- **BM25 stays and no embeddings are added.** The single held-out miss shares no words with its answer. The
  earlier experiment measured hybrid retrieval at +10.9 points, at about 3.5 times the latency. That needs a
  vector store, an embedding model and backfills on the free tier, and its effect on false acceptance has not been
  measured. Hybrid remains the documented next step.
- **No diversity change.** No question showed a long document crowding out another.
- **"Who issued invoice X?"** now asks for the seller, for invoices, bills and credit notes only.
- **The answer checks were tightened.** When a question names a document number, a fact must come from the
  document that prints that number. A document number the question already states is never its answer.

## 7D. Operational metrics

**Existing:** the HLD listed signals as queries, and nothing could be seen in the app.
**Improvement:** `public.practice_metrics(p_actor, p_firm)` (migration `20261219010000`) is a security-definer
read that only the server may call. It applies the same manager check as the write functions. It returns counts
and timings only: document states, oldest queued age, failures by stage, upload-to-Ready and processing medians,
model calls (today against the practice's own limit, and the last 24 hours by purpose), question reuse,
answers from facts, and median and 90th-percentile answer time. The windows and denominators are in the
[LLD](../../LLD/README.md#processing-health). `GET /api/firms/:firmId/metrics` serves it, and the overview shows a
**Processing health** panel to owners and admins in the existing Oxford Blue style.

![Processing health, local data](phase-7-screenshots/processing-health-1440.png)

**Verification (local stack and CI):** owner and admin get 200; accountant and client get 403; another practice,
a made-up practice and a made-up actor get 404. Direct calls with a user's own key are refused (42501). Counts
equal the practice's own documents, and the response holds only numbers and a timestamp: no ids, emails or file
names. The panel is absent for the accountant, has no horizontal overflow at 390 px, and logs no console errors.
A duplicate heading id was found while checking the panel and fixed.

## 7E. Answers from facts

**Existing:** every answer needed a model call, so with no key or no quota only evidence was shown.
**Improvement:** `src/lib/answers/deterministic.ts` runs before the model. It answers only when the question names
one document (by its printed number, or by the chosen document) and asks for a party role, a named party's GSTIN,
the printed total, or the original invoice. There must be exactly one distinct value, none flagged for review, and
`validateAnswer` must return `answered` with no uncertainty. A missing value is never rendered as 0, and a subtotal
or recalculated total is never used. The result is `generation: "deterministic"`, badged "From extracted fields".

**Tests** (`tests/unit/chat-deterministic.test.ts`): the safety conditions; refusal without a named document, with
a flagged or disagreeing value, or for an unsupported field; and runs with the model `provider`, `quota`, `busy`
and `timeout`. In those runs a structured question is answered without calling the model, while other questions
keep the evidence-only reply and cache nothing. **Measured:** benchmark 6/37 answerable answered with 0 wrong; the
capacity run answered 2/2 structured questions in 128–183 ms with no model call.

## Test matrix

| Check | Where | Result |
|---|---|---|
| Typecheck, lint | Local and CI | Clean |
| Unit (`npm test`) | Local and CI | 232 passed, 1 skipped |
| Supplied-fixture evaluation (`npm run eval`) | Local, saved OCR | Pass; scores unchanged |
| Unfamiliar evaluation | Local | Pass |
| Separate PostgreSQL fixture suite (`chat-fixtures.test.ts`) | Disposable local database with every migration | Pass (with `bm25-4`) |
| Retrieval benchmark | Local stack | Pass; see above |
| Database, app, upload and scheduler integration | Local stack | 85 passed, 6 skipped (by design) |
| Full integration including the 20 queue tests | CI, throwaway stack | 106 passed, 5 skipped |
| Production build | Local and CI | Pass |
| Browser regression: processing health at 1440 and 390 px, by role | Local | Pass, 0 console errors |
| Release check (`scripts/verify-release.mjs`), stub model | Local stack | 22/22 |
| Release check with real Gemini (`--model`) | Local stack, after the fixes | 29/30; see below |
| Migration review | Both migrations are additive: a new read function, and a same-signature replacement of the ranking function. No table or data change. Hosted definitions match local by MD5, and grants are unchanged | Pass |

## Production verification

| Check | Result |
|---|---|
| Deployed build | `/api/health` → `{"ok":true,"database":"reachable","build":"9b39f152f09a"}` |
| Public pages, signed-out API | `/` and `/signin` 200; metrics signed out 401 |
| Hosted migrations | `20261219010000`, `20261219020000`, `20261219030000` applied (owner approved). Hosted `chat_retrieve` matches the tested local definition by MD5, with unchanged grants; `practice_metrics` executable by `service_role` only |
| Five accounts, roles, client-level and cross-firm denial | **Pending owner run** |
| 14-step concurrency demonstration | **Pending owner run** (14/14 locally, with real Gemini) |
| Real Gemini questions: Cedar, paraphrase, Juniper, Meridian, unsupported, new scan, citation, reuse | **Pending owner run** with `--model` (7/8 locally; about 14 model calls) |

To run it, fill in the five logins in a config file kept outside the repository (the shape is in the script's
header), then:

```bash
node scripts/verify-release.mjs <config.json> --model --out release-check.json
```

On its first run the check creates two practices, "Release check A" and "Release check B". Each run adds one new
client to each and uploads only synthetic files there. It never writes to the demo practices. Its report holds
statuses, counts, file names and timings only.

### Real-model release check (local)

The same script ran on the local stack, served by a production build with a real Gemini key: a separate free-tier
key, so production's quota was not used. The first run passed 26/30:

| Failure | Cause | Outcome |
|---|---|---|
| Cedar paraphrase | Gemini returned 503 | Provider-side and temporary; it passed on the next run |
| "Who is the seller on invoice NST-441?" | Evidence took another invoice's seller | Refused as unverified; fixed |
| RM-071 seller, manufacturer and GSTIN | The seller was never a candidate ("sold" did not search for seller wording; page spreading) | Refused as unverified; fixed |
| Answer reuse | The local Cedar client holds a failed test file, and answers are reused only when no file in scope failed | By design; production Cedar has no failed file |

No wrong answer was shown: every gap ended in a refusal. The fixes are general (see the retrieval
[README](../../evaluation/retrieval/README.md#after-the-first-real-model-release-check)): requested roles come first
from the document the question names, roles asked in other words search for the role's terms, the printed total's
wordings form one vocabulary group, and migration `20261219030000` exempts the named document's role fact from
page spreading. The benchmark shows no regression and three improvements.

After the fixes, the run passed **29/30**. NST-441 is answered from extracted fields, without a model call. RM-071 is
answered with seller, manufacturer and GSTIN, citing the invoice and the registration scan. The local
Meridian client was given the registration scan, so that it matches production's. The one failure left is the
local answer-reuse case above.

Local test set-up, disclosed: my earlier local runs had used the local owner's 40 questions for the day, so the
local per-person limit was raised to 80 for the final run and then restored. The local owner had also reached the
5-practice limit, so the script now reuses its practice (above), and two stamped local practices were renamed to
match. Production's limits and data were not changed.

## Concurrency, recovery and tenant isolation

The local release check covered the 14 steps in two new practices, with independent sessions:

- **Steps 1–4:** a scan was accepted while Ready documents existed. Questions were served from Ready documents
  during processing, and the processing scan was counted, not searched. The other practice's question used only
  its own documents.
- **Steps 5–7:** the scan was published and then searchable, and a repeat question reused its evidence.
- **Steps 8–9:** the same bytes under another name were reported as a duplicate, with no new document or hit.
- **Steps 10–12:** a damaged file failed with `pdf_damaged` and search kept working. A retry requeued it, ran it
  again and failed it the same way, and the other documents stayed Ready.
- **Steps 13–14:** an unassigned client in the same practice was 404, and the other practice was 404.

Same-workspace index changes are protected separately, by the snapshot check (409 `index_changed`). That is
covered by unit and CI tests, not by this cross-practice run. The local run was built from the working tree that
became `a73a1c3`, while HEAD was `5e99eec` (its build id).

## Performance (local unless stated)

| Measure | Value |
|---|---|
| 50 PDFs, three selections, to all Ready | 21.7 s; batches accepted in 2–10 s |
| Retrieval, 9-document synthetic client | median 20–24 ms across runs, slowest 104 ms |
| Answer from facts | 128–183 ms, no model call |
| Production | not load-tested; see the HLD estimates |

## Limitations

- The signed-in production checks are not yet run (above).
- The benchmark is small and synthetic, and shares its author with the code. Oracle acceptance measures the
  checks, not a model's choices.
- Answers from facts are deliberately narrow. Coverage beyond single values still depends on the model.
- The capacity run used digital PDFs with the model blocked, on one machine.
- Processing health is per practice; there is no service-wide view or alerting.
- The release-check practices remain in the owners' lists after a run. Practices cannot be deleted in this version.

## Release identity and public candidate

- **Private development main:** `9b39f15` deployed; documentation commits after it are listed in the final message.
- **Deployed build id:** `9b39f152f09a`.
- **Public candidate:** regenerated from the final tree by the same sanitization rules. It has its own history (none
  yet), so its commit will differ from the private one. Correspondence is by the source manifest (path, size,
  SHA-256 for every file, plus the list of withheld files): [`phase-7-source-manifest.json`](phase-7-source-manifest.json),
  kept in the private repository only. The candidate is rebuilt from the final private commit; its source commit,
  Git tree and file count are in that manifest and in the final message to the owner. It is staged, not committed.
  It is verified on its own: fresh `npm ci`, typecheck, lint, unit tests, production
  build with placeholder configuration, synthetic generation reproducing the fixtures byte for byte, the synthetic
  evaluation, 47 Markdown files with no broken links, and a secret and privacy scan. The scan's one match is the
  audit's PowerShell example, a pattern, not an address. 16 paths are withheld or stubbed as before: the fixture
  OCR transcriptions, 8 fixture screenshots, and the full register transcription.
- **Outstanding publication actions (owner):** run the release check on production; supply or confirm the GitHub
  noreply identity; approve publication. The private repository stays private.
