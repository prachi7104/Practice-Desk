# Phase 4 integration and release

**Verdict: RELEASED WITH KNOWN LIMITATIONS.** Search, grounded answers and chat are merged into `main`, the hosted
database is migrated, CI passes and production runs the integrated code. Live Gemini gave checked, correctly
cited answers for the Cedar deadline, the Meridian supplier, manufacturer and GSTIN, and the Juniper suppliers
and timber GSTIN; a repeat came from the cache. The Juniper question first failed because of a ranking bug with
plural roles, which is fixed, covered by tests and re-verified live. The unsupported question got no invented
answer. The live integration suite passes against production. Chat itself was exercised live on a local build
against the hosted database, not on the production URL: the six-request budget was spent there.

Integrated on 17 Dec 2026 by Claude Code (integration, push and deployment owner). Codex wrote the Phase 4 branch.

## What was released

| | |
|---|---|
| Final `main` | Code at `4411be8`; this report is committed on top. Pushed without force: `e94591a..ccd2ddb`, `ccd2ddb..4411be8`, then the report. |
| CI | Run `50020431158` on `4411be8`: **passed**. `checks` (typecheck, lint, unit 161 passed + 1 skipped, build, bundle secret scan) and `security` (every migration from empty on a throwaway Supabase stack, integration suite 102 passed, 5 skipped: the live scheduler tests, which need a deployed `APP_URL`). The earlier run `50018980785` on `ccd2ddb` failed; see Tests. |
| Hosted migrations applied (practice-desk only) | `20261218040000_retrieval`, `050000_chat`, `060000_chat_snapshot_validation`, `070000_review_count`, `080000_chat_helpers_definer`. Each verified locally first; dry run, then `supabase db push`. |
| Production | https://practice-desk-sable.vercel.app, deployment `dpl_DVcx1WL3BfsFKPcusJWPZmVC29p7` (`practice-desk-740y24ls3`), deployed with the Vercel CLI from a clean tree at `4411be8` (only this report, untracked, was also uploaded). CLI deployments carry no Git metadata, so the commit was confirmed by behaviour: the chat API, absent from the Phase 3 build, answers 401 `unauthenticated` without a session. |
| Codex branch | `codex/retrieval-chat` at `585f94b`, merged with `--no-ff` as `e4d1795`; no conflicts. Its worktree was not touched. |

Commits added on top of the Codex branch:

| Commit | What |
|---|---|
| `edc492e` | Phase 3 review report |
| `e4d1795` | Merge of `codex/retrieval-chat` |
| `f56ecca` | Phase 3 findings: `review_count` counts only `review` warnings (migration `070000`, with backfill); the scorer checks every register row and matches table cells by column |
| `85f99ff` | Database types regenerated from the hosted schema; the chat wrapper's types adjusted so `null` (all documents) still type-checks |
| `136f1cd` | README, HLD, LLD and evaluation docs |
| `61cf9ed` | Ranking fix found by the live check: plural roles ("suppliers") are treated like singular ones |
| `ccd2ddb` | A rejected answer is no longer described as a provider outage |
| `4411be8` | Migration `080000`: the four chat helper functions become `security definer` (found by CI, below) |

## Phase 3 findings

| Finding | Resolution |
|---|---|
| N1 `review_count` counted information notes | `070000` redefines `publish_document` to count warnings whose severity is `review`, and backfills published documents. Hosted check after uploads: on all 9 documents `review_count` equals the number of review warnings (digital invoices with one information note now show 0). |
| N2 scorer blind spots | Table cells must sit under the expected column heading. All 173 register rows are compared cell by cell against rows read from the PDF independently (`evaluation/register-truth.mjs`). Page 2 of the two-page timber scan is checked row by row. The stricter check found the receiving log's expected headings were wrong (the app was right) and they were corrected from the rendered page. |
| N3 stale handoff lines | `docs/handoffs/retrieval-contract.md` updated: hosted migrations, production state, resolved items. |
| Denominators and handwriting | `evaluation/README.md` lists each measure's denominator and how it is checked, and explains the one handwriting miss. |

Offline evaluation after the fixes: 15/15 outcomes, 14/14 types, 69/69 fields, 318/318 rows, 9/9 sums,
**502/502 cells**, **173/173 register rows**, 29/29 snippets, 8/9 handwriting, 14/14 warnings, 0 false alarms.

## Tests

| Check | Result |
|---|---|
| Unit tests (`npm test`) | 161 passed, 1 skipped (162). The skipped one is the opt-in database fixture suite. |
| Database fixture suite (`tests/unit/chat-fixtures.test.ts`) on a local PostgreSQL 17 with every migration | Passed, with the new plural-supplier regression, and again on a fresh database with `080000`. Retrieval RPC 88–109 ms. |
| Focused chat tests: grounding, workflow, provider, route, mutations | All pass, including Codex's 11 review reproductions and the new plural-role test |
| 12 extra grounding probes of my own | All pass: wrong evidence id, extra prose field, partial sentence, business vs calendar days, inserted "not", 41 vs 14, embedded instruction, seller passed off as registrant, different-name registrant, correct manufacturer→registrant link, review-flagged party (partial, not cached), unverified (nothing cached) |
| Phase 3 database checks (`p4db`) on the merged migrations | 48/48, before and after `080000` |
| Migrations from empty, locally | All apply; chat tables have RLS and no grants to `anon` or `authenticated`; public chat functions are `service_role` only; private ones have no grants; every definer function has an empty `search_path` |
| Typecheck, lint, production build | Pass |
| Full integration suite | Run by CI on an isolated Supabase stack. The first run (`50018980785`, on `ccd2ddb`) failed one assertion: the project requires every function in `public` and `private` to be `security definer` with an empty `search_path`, and Codex's helpers `chat_snapshot`, `chat_scope`, `trim_chat` and `require_chat_snapshot` were `security invoker`. They had no grants, so nothing was exposed, but the rule is the project's. Fixed by `080000`; every catalogue assertion of that test re-checked on a fresh local database and on the hosted one. My earlier local check had covered `search_path` and grants but not `prosecdef`. |
| Hosted security advisors after migrating | Only the existing notices: RLS enabled with no policy on private tables (intended) and leaked-password protection (not on the free plan) |

## Signed-in smoke test

Run in the browser pane against production builds of the integrated code (`85f99ff` for live questions 1–4,
`61cf9ed` from question 5 on) on localhost, connected to the hosted database and the hosted Gemini key, with the seeded demo accounts. The
built-in browser signs in only on localhost, so production was checked separately (below).

| Step | Result |
|---|---|
| Upload through the page | Firm A: 3 Juniper and 4 Meridian fixtures. Firm B: 2 Cedar fixtures. All 9 reached Ready. |
| Gemini 503 while reading scans | Three page calls got HTTP 503. The jobs waited without using an attempt and finished on the next tries; 6 page calls in all. |
| Ask, all documents (Cedar) | Answered from the agreement in its own words, cited to p. 13, line 10 |
| Open evidence | The citation opened the agreement at page 13 with §13.2 highlighted |
| Ask, one document (timber scan) | Scope was that document only: 1 Ready, every evidence item from it |
| Cache reuse | The Cedar question again, in other case and spacing: retrieval and answer reused, 83 ms, no model call |
| Index invalidation and stale history | "Read again" on the steel invoice published generation 2 and moved the workspace index from 3 to 4. All three earlier Juniper questions came back with their results withheld. |
| Generation-pinned citations | The old `&generation=1` link shows "Citation superseded". The old page image (`?v=1`) returns 404 from the server; the browser had kept its own five-minute private copy of the one image it had already loaded. |
| Cross-firm denial | Firm B's owner gets 404 for Firm A's Juniper workspace, its chat page, history and question API |
| Same-firm, unassigned denial | Firm A's accountant (Juniper only) gets 404 for Meridian's chat page, history, question API, document page and page image; a Juniper question naming a Meridian document is 404; an extra request field is 400 |
| History per person | The accountant's Juniper history is empty; the owner's questions are not shown |
| Denied requests | Create no message, cache entry or model call |

## Live Gemini (`gemini-3.5-flash-lite`, free tier)

Six chat requests in total, the order's maximum; five reached the model. No retries.

| # | Question | Outcome |
|---|---|---|
| 1 | Cedar: how long to file a claim if a cold-chain delivery arrives late (all documents) | **Answered and checked.** "…a remedy request must be received within 14 calendar days after the scheduled delivery date." and "This specific rule overrides the standard shipment deadline in Section 01.", both cited to the agreement p. 13, line 10. 3.7 s. |
| 2 | The same question, other case and spacing | **Reused** from the cache: retrieval and answer, 83 ms, no model call |
| 3 | Meridian: who supplied the steel, who manufactured it, and the manufacturer's GSTIN | **Answered and checked.** Seller Rivetlane Metals Distribution, manufacturer Arcbeam Rolling Works (both from the distributor invoice), GSTIN 05DEMOX0105A1ZX from the separate registration scan, linked by the same printed name, both sources cited. 5.3 s. |
| 4 | Juniper: "Which suppliers issued invoices to Juniper Transit?" | **Withheld.** The model replied (5 output tokens, consistent with choosing nothing), but evidence held only buyer and consignee facts, so no answer could be checked. Cause: "suppliers" (plural) neither requested the seller role nor expanded to "seller", and the client's own name matched every invoice. Nothing wrong was shown; the passages were. Fixed in `61cf9ed`. |
| 5 | The same phrasing after the fix, plus "and what GSTIN is listed for the timber supplier?" | **Answered and checked.** Northforge Steelworks, Cedarline Timber Company and Dockstep Industrial Footwear, each from its own invoice, and Cedarline's GSTIN 05DEMOX0205T1ZX. 4.2 s. |
| 6 | Unsupported, timber scan only: "What is the Wi-Fi password at the receiving depot?" | **No answer given.** The model's reply (10 output tokens, again consistent with choosing nothing) did not yield a checked answer (`unverified`); the page shows the three ranked passages and says it could not verify an answer. Correctly invented nothing, but is labelled "could not verify" rather than "not found" (see limitations). |

Model calls recorded for chat: 5, all `schema_valid`, 459–1,072 tokens in. No 429 or 503 on chat; the provider
fallback was therefore not exercised live. It is covered by the provider and workflow unit tests, and the
document reader's own 503 handling was seen live (above). Answer cache after the run: 3 answers (1, 3, 5);
the two rejected results stored evidence only.

## Production checks

| Check | Result |
|---|---|
| `/api/health` | `{"ok":true,"database":"reachable"}` |
| Chat route without a session | GET 401, POST 401 `unauthenticated`; the chat page redirects to sign-in. Confirms the Phase 4 build is live. |
| Headers | Nonce-based CSP, `no-store`, HSTS and `X-Frame-Options: DENY`, as before |
| `APP_URL=https://practice-desk-sable.vercel.app npm run test:integration` | **85 passed, 22 skipped, 0 failed** (11 min). Real signed-in sessions against production: sign-up, allowed and denied access, invites and role changes, row-level security and refused direct writes (including the catalogue rule that failed CI first), private storage, upload to Ready, no caching across users, and the live scheduler. Skipped by design on a shared database: the queue tests and the tests that break a policy on purpose (CI runs them), and the signature test that needs the scheduler secret locally. The run deleted its own users and firms; the hosted project is back to the 5 demo accounts, 2 firms, 4 workspaces and 9 demo documents. |
| Chat and citations on production | Not exercised with a model call: the order's six chat requests were all used on the local build, which ran the same code against the same hosted database and Gemini key. |

## Limitations

- **Answers are checked by rules, not by understanding.** The model only picks sources; the server shows them
  in the source's wording after checking numbers, dates, units, negation and before/after. A limited set of
  sentence shapes is supported; anything else falls back to the passages.
- **A model that declines and a model whose picks fail look the same.** Both show "We could not verify an answer
  from these passages". Codex's design reports "not found" only when nothing was retrieved, because a decline
  does not prove the answer is absent. Kept as designed.
- **Search matches words.** BM25 over English stems with a short expansion list. Question 4 showed how a
  phrasing can miss; the plural case is fixed, but other phrasings can still rank the wrong facts.
- BM25 statistics are computed per question over the chosen documents. Fine at this app's caps; larger
  workspaces need stored statistics or a search index (see HLD, Scale).
- Handwriting reads vary between calls (offline 8/9); every handwritten value is flagged for review.
- The rejected-answer wording fix (`ccd2ddb`) was checked by typecheck, lint and build, not seen in the browser:
  showing it needs another rejected live answer, and the request budget was spent.

## Blockers and owner actions

None blocking. For Prachi: make the repository public before submitting, delete old Vercel deployments if
wanted, and restore the paused `skillsync-guest-demo` project afterwards. The demo data used here (9 documents,
6 chat messages) is left on the hosted database for reviewers.
