# Phase 4 local smoke test and review

Reviewed base `8be203552191fd78325a543edb589f8a34f2e4ef` on `codex/retrieval-chat`.

## Local environment and authenticated smoke test

I used a separate disposable Supabase Docker stack named `practice-desk-phase4-review`. Before loading test credentials I verified API and Storage at `127.0.0.1:54321` and PostgreSQL at `127.0.0.1:54322`. The original environment file was left untouched. A temporary launcher read only the authorized Gemini field for the live run, and a process-wide guard restricted the app to loopback and a single Gemini POST. The other tests kept Gemini network access disabled.

Supabase applied both Phase 4 migrations after the three Phase 3 migrations. Local type generation produced 543 lines and included all five chat-related public RPCs. The output was kept in the ignored review area. I created two firms and separate users and workspace assignments, then uploaded the original Cedar service notice and vendor agreement through Storage. The real worker published both at generation 1, with 2 and 24 pages respectively. The extraction run used zero model calls.

An authorized accountant signed in through Chromium and asked the requested question as written. Gemini returned HTTP 503 with zero returned claims. The app reported that generated answering was unavailable and showed eight ranked passages. The agreement was first, with §13.2 on page 13, lines 10–13. The service notice was second, with its page 1 incident-intake text. Clicking the agreement citation opened page 13 in the actual inspector, loaded the page image and highlighted line 10. The highlighted line began the 14-day requirement, and the adjacent transcription contains the calendar-day unit, the scheduled delivery date trigger and the override. The live generated result is blocked by the provider response.

The ledger went from zero rows to one chat reservation recorded as `unavailable` with HTTP 503. The live response created zero answer-cache entries. No live retry was sent. The repeat query was exercised separately with a deterministic response and Gemini egress disabled.

### Authenticated access results

| Check | Observed |
|---|---|
| Authorized accountant's chat and history | HTTP 200 and own message visible |
| Second assigned accountant reading the same workspace | HTTP 200 with empty personal history |
| Same-firm accountant assigned elsewhere | HTTP 404 for Cedar and HTTP 200 with empty history in the assigned workspace |
| Cross-firm owner opening Cedar | HTTP 404 |
| Cross-firm owner supplying Cedar's document ID to their own workspace chat | HTTP 404 |
| Ordinary authenticated user calling retrieve, cache lookup, history or finish directly | HTTP 403 for each RPC |

### Deterministic answer and repeat-query result

A local transport supplied two claims through the normal application validator. The first stated that a remedy request must arrive within **14 calendar days after the scheduled delivery date** and that §13.2 overrides the standard deadline in Section 01. The second stated that the service notice does not set the filing deadline and refers the reader to the signed agreement. The app accepted and cited both claims, then saved one answer-cache entry. The identical second question reused retrieval and the validated answer. The ledger stayed at two rows across the repeat, consisting of one real Gemini 503 and one simulated 200. The agreement citation again opened page 13 at highlighted line 10.

A separate PostgreSQL check confirmed a hit for the same scope and misses for a different firm, a different document filter and an expired entry. Inserting 205 synthetic entries in a rolled-back transaction exercised the 200-entry per-workspace cap. With one database session holding the workspace publication lock, a second session submitting an old snapshot waited about two seconds and then received no saved result. The old cache entry was unavailable on the new snapshot, and a new history request withheld the superseded answer. The fixture suite separately ran the worker's actual publication RPC and checked that pending evidence becomes searchable only on publication.

## Focused review findings

A separate review agent inspected commit `eff6dc5`. I reproduced the grounding findings with eleven deterministic cases. The baseline should be held for integration until the high-severity issues are addressed.

| Severity | Finding | Location |
|---|---|---|
| High | Reversing the notice's negation or changing the scheduled-date trigger from after to before was accepted and cacheable. An unrelated quote and one instruction embedded in a document also supported an invented extension in the probe. | [Grounding validation](../../src/lib/answers/grounding.ts#L64) |
| High | Replacing days with minutes or changing an October deadline to November passed validation. Seller and manufacturer GSTINs could also be swapped in prose if the structured party fields kept their correct bindings. Wrong hours and invented evidence IDs were rejected in the control cases. | [Date and unit checks](../../src/lib/answers/grounding.ts#L45), [Party bindings](../../src/lib/answers/grounding.ts#L79) |
| Medium | Accurate paraphrases can be rejected. One case changed a spelled-out fourteen to 14. The independent reviewer also confirmed rejection of an accurate generic supplier deadline without a named party. | [Literal and role checks](../../src/lib/answers/grounding.ts#L73) |
| Medium | A fresh history request withholds superseded results. A mounted chat can still display old citations after Refresh documents because the component refreshes server props without refetching history. The inspector then resolves the link against the current generation. | [History load and refresh](../../src/components/chat/workspace-chat.tsx#L26), [Rendering retained history](../../src/components/chat/workspace-chat.tsx#L105) |
| Medium | A model reservation counts immediately. The final ledger update ignores an RPC error, and provider `ok` means schema parsing succeeded before grounding. Ledger status and validated answer status must be checked separately. | [Ledger wrapper](../../src/lib/chat/mutations.ts#L32), [Provider completion](../../src/lib/answers/provider.ts#L91), [Grounding in workflow](../../src/lib/chat/workflow.ts#L38) |
| Low | Snapshot comparisons in service-only RPCs use SQL `<>`. Explicit NULL from a privileged caller can bypass the comparison in retrieval. The normal HTTP route passes a non-null parsed snapshot. | [Retrieval scope check](../../supabase/migrations/20261218040000_retrieval.sql#L44), [Finalization check](../../supabase/migrations/20261218050000_chat.sql#L74) |

The Phase 4 migrations follow `20261218030000_chat_calls.sql`. Chat reserves against Phase 3's `private.model_calls` and the shared advisory lock through `reserve_chat_call`, then reports through `finish_model_call`. The Phase 4 migrations create no model budget tables. The existing deterministic tests also exercised valid conflicting clauses, invented evidence IDs, a strict structured role mismatch, an unsupported question, and provider timeout and rate-limit fallback.

## Verification and disposition

- Unit suite passed 132 tests. The one opt-in fixture test was skipped in the default run and passed separately against disposable PostgreSQL using the original UBI fixtures.
- Typecheck, lint and the production build passed with local configuration. The smoke tests used that production build against the full local Supabase stack.
- Eleven independent deterministic grounding cases were rerun in the worktree. Three control cases behaved as expected, seven unsupported or incorrect cases were accepted, and one accurate paraphrase was rejected.
- The full repository integration suite was outside this focused review. The authenticated Chromium run, real worker publication, SQL checks and independent review are the evidence for the findings above.

Hold integration for the high-severity validation defects. The next integration review should verify negation, deadline triggers, date and duration equivalence, and party-to-GSTIN bindings in the rendered answer. It should also verify history revalidation on refresh and the ledger completion outcome. Recheck live answering when Gemini is available and a new live request is authorized.
