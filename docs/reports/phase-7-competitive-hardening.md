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
- **Production.** CI-verified commit `5c447ba` is deployed (CI run 50249346627), and `/api/health` reports build
  `5c447ba278eb`. No migration was needed for it. The three earlier additive migrations were applied with the owner's
  approval. The owner's signed-in production run of the release check passed 29/30: all account and role checks
  (admin and client user included), all 14 concurrency steps, and 7/8 real-model questions. The miss was a refused
  answer, not a wrong one.
- **Final targeted hardening.** The release check now measures overlap between queries and processing: observed
  locally with real Gemini, 28/28, and pending one more owner run on production. Same-row label/value pairing and a
  table-termination rule raised unfamiliar fields from 33/41 to 40/41, and held-out fields from 12/25 to 20/25 (blind
  baseline kept), with no wrong values and no model calls. Targeted vision recovery was evaluated and not built.

**Verdict: GO for submission; HOLD on publication of the public copy.** Production overlap stays unobserved until
the owner runs the strengthened check once on production. The public candidate waits for the GitHub noreply
identity and the owner's approval.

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
| `9b39f15` | Real-model release check recorded | 50223533541 success; deployed until the final hardening |
| `c41584d` | Release check measures query and processing overlap | |
| `dd5c31f` | Held-out extraction documents and their first-contact results | |
| `d9d1d9d` | Same-row label/value pairing; totals end item tables | |
| `c881756` | Totals under another wording accepted by the answer check; `source-bound-6` | |
| `5c447ba` | Final hardening results and reviewer upload guidance | 50249346627 success; **deployed** |

Later commits change documentation only. The deployed application is `5c447ba`.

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
| Deployed build | `/api/health` → `{"ok":true,"database":"reachable","build":"5c447ba278eb"}` |
| Public pages, signed-out API | `/` and `/signin` 200; metrics and chat signed out 401 (chat without a same-site Origin 403) |
| Hosted migrations | `20261219010000`, `20261219020000`, `20261219030000` applied (owner approved). Hosted `chat_retrieve` matches the tested local definition by MD5, with unchanged grants; `practice_metrics` executable by `service_role` only |
| Five accounts, roles, client-level and cross-firm denial | **8/8 passed** on production (owner's run, build `9b39f152f09a`, 2026-12-18 05:05–05:06 UTC) |
| 14-step concurrency demonstration | **14/14 passed** on production (same run) |
| Real Gemini questions: Cedar, paraphrase, Juniper, Meridian, unsupported, new scan, citation, reuse | **7/8** on production. Meridian was refused as unverified, not answered wrongly (below) |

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

### Production run and the independent audit

The owner ran the release check on production with the five demo logins: **29/30**. The one failure is the
Meridian question, which was refused as "unverified" with no claims. A read-only production query showed the
evidence held every needed fact: the RM-071 number, seller Rivetlane, manufacturer Arcbeam, and the registrant's
GSTIN on the registration scan. So the answer checks rejected the model's selection. The raw model output is not
stored, so the exact rejected selection is unknown. The checks were not loosened on a guess. A refusal is the
designed outcome when a selection cannot be verified.

The independent audit returned **GO WITH DISCLOSED LIMITATIONS**: 30/32 production browser checks passed, two
were unobserved and none failed. The two unobserved checks were the admin and client-user sign-ins. The owner's
production run above covers them: it signed in as the admin and the client user. Both had their own roles, the
client saw only its assigned client, both were refused processing health and team management where they should be,
and both got 404 for an unassigned client. Before this hardening, the release check showed that answers succeeded
during processing, but not that they overlapped in time. That gap is closed below.

## Final targeted hardening

### Query and processing overlap, measured

`scripts/verify-release.mjs` now has an overlap step that does not count a successful answer as proof of
concurrency. In a new client of "Release check A", it publishes a small digital invoice and prepares three
questions. Then it uploads a three-page synthetic scan (`evaluation/release/fixtures/overlap-delivery-register.pdf`,
143 KB, no text layer, made by `evaluation/release/overlap.ts`). It waits until the scan's status is Processing with
pages still unread. Only then does it send all three questions at once:

1. a same-client question about the Ready invoice;
2. a same-client question that only the unpublished scan can answer;
3. the second practice's owner asking about its own agreement.

Afterwards it reads the status again and follows the scan until it is published. Overlap counts as **observed**
only if all three hold:

- Processing was seen before sending;
- Processing was seen again after every answer came back;
- every answer's server time is earlier than the scan's server Ready time.

Otherwise the result is recorded as **unobserved**, never as passed.

Local run, with real Gemini (`GEMINI_API_KEY_2`), 28/28 checks:

| Event | Time (UTC, 2026-12-18) |
|---|---|
| Scan uploaded (server `created_at`) | 07:00:00.310 |
| Processing seen, 0 of ? pages read; three questions sent | 07:00:00.398 |
| Answers stored by the server | 07:00:01.051, 07:00:01.055, 07:00:02.046 |
| Processing seen again after the answers, 0 of 3 pages read | 07:00:02.163 |
| Scan published (server `ready_at`) | 07:01:29.595 |

- **Same-client question:** used only the Ready invoice, and its snapshot recorded 1 Ready and 1 Processing.
- **Question about the unpublished scan:** found none of its text (no files, status incomplete).
- **Other practice:** used only its own agreement, with 0 Processing in its snapshot.
- **After publication:** the scan's run number was found in the scan, with fresh retrieval, so the earlier evidence
  was not reused. Asking again **reused** the new evidence.

The scan's pages went back to the queue once in this run, because the model was busy. The scheduler resumed them
and the scan published 89 s after upload. A first local run had shown this case as unobserved: the local stack has
no scheduler, so the scan did not resume within the wait. The script now waits up to 7 minutes. Locally, a small
script stood in for the scheduler by calling the signed job endpoint, as production's database scheduler does.

**Production overlap:** the strengthened script must be run once more by the owner, after deploying this commit.
It reads 3 scan pages and asks 4 more questions. Until that run, production overlap stays **unobserved**; the
production evidence so far is the 14-step run, which shows correct answers during processing but not timing.

### Layout-aware extraction

Before changing any rule, I wrote four new held-out documents (`evaluation/heldout/`) and recorded their first
contact. The change was then tuned only on the confirmed weaknesses of the unfamiliar set. It is general and bounded:

- **Same-row pairing.** A known label alone on its line is paired with the nearest line to its right on the same
  row: at least 60% vertical overlap, starting after the label, at most 70% of the page width away. Table lines
  are left to the table rules. A label already paired by an older rule is skipped, so existing behaviour wins
  whenever it succeeds.
- **Field-specific validation.** The value must have the label's shape: a GSTIN pattern for GSTIN labels, a
  readable date for date labels, an identifier-like code for number labels, a number for totals, and a short
  non-numeric name for registration names. A value that is itself a label is refused. So a label never takes a
  neighbouring label, a heading or the wrong kind of value. A unit test shows "Invoice Date" beside "Delivery
  note", and "GSTIN" beside "Pending", both left empty.
- **Labels inside tables.** A known label beside a value of its shape inside a table row or a table's heading line,
  such as "TAX INVOICE | Invoice No. | TW/INV/0457".
- **Table termination.** A table line with no description, whose first filled cell is a total label and whose last
  is a number, is a total, not an item. This fixes the credit note's "Value of supply" printed under the quantity
  column. An item always has a description, so no real item row can match.

No identifiers, amounts, file names or expected values are in the rules.

| Set | Measure | Before | After |
|---|---|---|---|
| Unfamiliar (tuning set) | Document type | 6/7 | 7/7 |
| | Fields | 33/41 | 40/41 |
| | Rows found / unexpected rows | 45/46, 1 extra | 46/46, 0 extra |
| | Rows add up to the printed net | 3/4 | 4/4 |
| | Cells, register rows | 41/41, 34/34 | 41/41, 34/34 |
| | Expected warnings / possible false alarms | 3/3 / 11 | 3/3 / 8 |
| | Facts on their cited page | 52/52 | 59/59 |
| Held-out (blind before, see its README) | Document type | 2/4 | 4/4 |
| | Fields | 12/25 | 20/25 |
| | Rows found | 2/3 | 2/3 |
| | Possible false alarms | 7 | 5 |
| | Facts on their cited page | 12/12 | 20/20 |
| Supplied fixtures | every quality column | unchanged | unchanged |
| All | Wrong values (a field holding something not printed for it) | 0 | 0 |
| All | Model calls / processing time | 1 / 1.3 s and 0 / 0.5 s | 1 / 1.0 s and 0 / 0.4 s |

- **Specific fixes:** the two-column registration certificate went from 0/4 to 4/4. The scanned invoice went from
  7/9 to 9/9, with the number and date that sat far from their labels. The credit note went from 7/8 to 8/8, with
  the extra row gone and the net total found.
- **First contact preserved:** the unfamiliar set's [first contact](../../evaluation/unfamiliar/results/first-contact.md)
  and the held-out set's [first contact](../../evaluation/heldout/results/before-spatial.md) are unchanged.
- **Held-out misses, not tuned away:** h2's status, and h4's side-by-side party panels and its single item row.
  h4's parties are left empty, never swapped.
- **Retrieval benchmark:** identical on every quality measure; only timings moved.

**Extraction version.** The stored extraction's shape is unchanged, so `EXTRACTION_VERSION` stays 1. Existing
documents are not reinterpreted. Their stored fields, facts, passages and index generation stay exactly as
published. The new rules apply to new uploads, and to **Read again**. Read again processes the document as a new
generation and publishes its fields, facts and passages together. The cache keys carry the generation, so earlier
evidence and answers are not reused. Documents read before and after this change can sit side by side, each
consistent with its own citations.

**A matching answer-check fix.** In the overlap run, "What is the invoice total of LCR-2231?" was refused even
though the evidence held the invoice's "Amount payable". The answer check required the fact's label to contain a
single word of the question, and "amount payable" matched only as a vocabulary phrase. The check now also accepts
a whole vocabulary phrase. A label sharing nothing with the question is still refused, and a test shows both cases.
The answer version is now `source-bound-6`, so answers cached under the old checks are not reused.

### Targeted vision recovery: not implemented

Deterministic same-row recovery closed every confirmed weakness. It added no model calls, no wrong values and no
lost citations. The remaining held-out misses are in digital PDFs whose text is already exact; their problem is
which value belongs to which label, and a vision call would add cost without fixing that. A targeted call would
also have to send a page region, validate the reading, cite it and reconcile it with the printed text. That is a
new path through the worker and the quota, for no measured gain, so it was not built.

The architecture is unchanged: PDF.js layout first, and Gemini vision only for pages without a text layer. Missing
fields stay missing with a warning. Conflicting readings stay for a person. Printed amounts are never replaced
by recalculated ones.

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

- Production overlap between queries and processing is not yet observed. The owner's production run predates the
  overlap step; locally it was observed with real Gemini.
- Held-out extraction still misses side-by-side party panels (h4) and one right-aligned status (h2).
- The benchmark is small and synthetic, and shares its author with the code. Oracle acceptance measures the
  checks, not a model's choices.
- Answers from facts are deliberately narrow. Coverage beyond single values still depends on the model.
- The capacity run used digital PDFs with the model blocked, on one machine.
- Processing health is per practice; there is no service-wide view or alerting.
- The release-check practices remain in the owners' lists after a run. Practices cannot be deleted in this version.

## Release identity and public candidate

- **Private development main:** `5c447ba` deployed; documentation commits after it are listed in the final message.
- **Deployed build id:** `5c447ba278eb`.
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
