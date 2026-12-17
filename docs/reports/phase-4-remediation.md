# Phase 4 targeted remediation

Reviewed base `e37120ee323b6ac1dbf50ff64cf89d6d06de95ba`.

## Grounding and history

The model returns source selections. The server compares an entire eligible sentence with the cited source and renders the source wording. It renders amounts, dates, references and party fields from source-linked facts. A manufacturer GSTIN from a different document requires a manufacturer party fact and a separate registrant fact with the same printed name. The output schema accepts no model-written claim prose. If any selection fails verification, the whole generated answer is withheld, the retrieved passages remain available, and no answer cache entry is written.

Matching allows whitespace and typographic punctuation, spelled-out durations up to twenty, and validated month-name or ISO dates. It preserves negation, units, calendar or business qualifiers, date values and before/after wording. Other spellings and ambiguous numeric dates can fall back to evidence. The excerpt shapes and query matching deliberately cover a bounded set of contractual statements. The application can display competing source statements, with each statement's qualifier, without inferring which one governs beyond wording the sources explicitly provide.

Chat history revalidates after submission, during document refresh, on window focus and every ten seconds in a visible workspace. Each response replaces the previous history, including nulls for superseded answers. Older grounding results are also withheld by answer version. Citation links carry the document generation, and the inspector and page-image endpoint reject a superseded anchor.

## Eleven review reproductions

| Case | Reviewed baseline | After remediation |
|---|---|---|
| Correct deadline | Accepted | Accepted from the complete source sentence |
| Invented citation | Rejected | Rejected |
| Reversed notice negation | Incorrectly accepted | Rejected |
| Before instead of after the delivery date | Incorrectly accepted | Rejected |
| Hours substituted for days | Rejected | Rejected |
| Minutes substituted for days | Incorrectly accepted | Rejected |
| November substituted for October in a month-first date | Incorrectly accepted | Rejected |
| Invented extension cited to unrelated office hours | Incorrectly accepted | Rejected |
| Embedded instruction treated as deadline evidence | Incorrectly accepted | Rejected |
| Fourteen rendered as 14 | Incorrectly rejected | Accepted with original source wording |
| Swapped seller and manufacturer GSTINs in prose | Incorrectly accepted | Rejected, and accurate bindings are rendered server-side |

## Migration and accounting

`20261218060000_chat_snapshot_validation.sql` is the forward migration. It makes the original retrieval and finish functions private and grants access only to validated wrappers. The wrappers reject SQL NULL, JSON null and malformed snapshot objects before dispatch. Existing scope and stale-write checks still run inside the private functions. I checked Claude's current local main for migration numbering. Its latest migration was `20261218030000_chat_calls.sql`; this file follows Phase 4's `040000` and `050000` migrations.

Chat retains the shared Phase 3 budget. The ledger records provider/schema success as `schema_valid`. The chat workflow separately decides whether the source selections are verified and cacheable. Ledger completion failures log sanitized diagnostics while the original reservation continues to count.

## Local verification

- The unit suite passed 144 tests. The opt-in UBI fixture suite passed separately against loopback PostgreSQL. It exercised Ready-only publication, scope and grants, malformed snapshots, cache invalidation, and source-bound selection for the Cedar agreement and service notice and Meridian's separate registration.
- The mounted Chromium regression used an authenticated workspace on disposable Supabase. It advanced the local document generation and workspace index, waited for the automatic history reload, confirmed the superseded answer had no citation, restored its question, and verified that the saved citation showed the superseded state and the old page-image URL returned 404.
- Typecheck, lint and the production build passed. No live Gemini requests were sent.

The browser regression lives in `tests/chat-history-smoke.mjs`. Run it against a loopback app on port 3159 and disposable Supabase on ports 54321/54322, seeded with the Cedar agreement and an assigned accountant. Provide `PHASE4_ACTORS` pointing to a JSON file with `accountant`, `firm`, `cedar`, and `agreement`, plus `PHASE4_DATABASE`, `PHASE4_PLAYWRIGHT_CORE`, and the local Chromium executable in `PHASE4_CHROME`. It seeds and cleans up its own history row and uses no provider calls.

The targeted release blockers are cleared for integration. Apply the forward migration with the application changes. Live response quality still needs a separately authorized provider smoke test before release. An ambiguous date or unsupported passage can require consulting the source directly. Citation generation pinning applies to links created by the updated chat; legacy unpinned URLs retain the inspector’s usual navigation behavior.
