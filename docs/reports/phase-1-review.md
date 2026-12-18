# Phase 1 independent review

Reviewed 16 to 17 December 2026 at commit `92ca498`. The last code change is `a703ef6`; later commits touch
only `README.md` and the implementation report.

## Verdict: PASS WITH NON-BLOCKING FINDINGS

| Severity | Count | Blocks Phase 2 |
|---|---|---|
| P0 critical | 0 | |
| P1 high | 0 | |
| P2 medium | 2 | No. F1 must be fixed before any document text is shown. |
| P3 low | 10 | No |

I found no way for one firm, or one client, to read or change another's data. Every mandatory gate has
direct evidence except Gemini's daily quota, which is still unknown.

**Inputs read:** the UBI brief (PDF), the approved design, the planner's Phase 1 order with its corrections,
the implementation report, `CLAUDE.md`, `AGENTS.md`, and all source, migrations, tests and history. The
order is not in the repository; I read it from the local record of the implementation session.

## Findings

### F1 (P2): No script policy, while scripts can read the session

- **Where:** `next.config.ts:20`; `src/lib/supabase/browser.ts:8`; `src/lib/env.ts:9`
- **Reproduce:** `curl -I https://practice-desk-sable.vercel.app/signin`. Then, signed in as an ordinary
  user, call `auth.updateUser({ password })` without giving the old password.
- **Expected:** injected script cannot run, or cannot take over the account.
- **Observed:** the policy has no `script-src`. The session cookie is not `HttpOnly`. The password change
  was accepted without the old password.
- **Impact:** one script injection would become a permanent account takeover. I found no injection point
  today: React escapes all output and the code has no `dangerouslySetInnerHTML`. The risk rises when the
  app starts showing text from uploaded files.
- **Minimal fix:** add a nonce-based `script-src` in `src/proxy.ts`, and turn on Supabase's secure password
  change setting.
- **Blocks Phase 2:** no. It blocks showing transcriptions, filenames in previews, or model answers.

The report discloses the missing policy and the readable cookies, but not the password change.

### F2 (P2): Client-level isolation on reads rests on one layer, not three

- **Where:** `src/lib/auth/guards.ts:45-53`; claim at `HLD/README.md:47-48`
- **Reproduce:** in a scratch copy, replace the `workspaces` policy with "any member of the firm", or turn
  row-level security off for that table, then run the project's tests.
- **Expected, from the HLD:** "three independent layers" must all fail before data crosses a boundary.
- **Observed:** `GET /api/workspaces/:id` returned 200 to an accountant who is not assigned to that client.
  `requireWorkspace` only asks the database for the row. It never checks the assignment itself, and the
  schema constraint covers cross-firm links, not same-firm access.
- **Impact:** none today, because the policy is correct and the tests catch both changes. A future policy
  mistake would expose clients inside a firm with nothing behind it. Firm-to-firm reads do have a second
  check, because `requireFirm` also filters by the caller's id.
- **Minimal fix:** in `requireWorkspace`, require a manager role or a `workspace_memberships` row for the
  caller. Otherwise, correct the HLD.
- **Blocks Phase 2:** no, but settle it before `requireDocument` copies the pattern.

### F3 (P3): A signed-out session can still read the Data API for up to an hour

- **Where:** `src/app/api/auth/signout/route.ts:7`; not mentioned in the LLD or the limits
- **Reproduce:** keep the access token, sign out, then call `/rest/v1/workspaces` with it.
- **Expected:** refused. **Observed:** the app returned 401, but the Data API returned 200 with the
  client's name. Tokens last 3,600 seconds.
- **Impact:** small. It needs a token that was already stolen, and lost roles or assignments still apply at once.
- **Minimal fix:** document it. If wanted, shorten the token lifetime or check `auth.sessions` in the helpers.

### F4 (P3): Some malformed names return 500

- **Where:** `src/lib/tenancy/schemas.ts:3`; `src/lib/http/errors.ts:37-39`
- **Reproduce:** `POST /api/firms/:id/workspaces` with `{"name":"ab\u0000cd"}` or a lone surrogate, `"ab\ud800cd"`.
- **Expected:** 400. **Observed:** 500 `internal`. A name made only of zero-width characters is accepted
  and shows as blank, and a name with a text-direction override is accepted.
- **Impact:** false server errors in the logs, and client names that can mislead.
- **Minimal fix:** refuse control, format and ill-formed characters in the shared `name` schema. Reuse it
  for filenames in Phase 2.

### F5 (P3): A demoted admin's invites look open, and work again if they are re-promoted

- **Where:** `supabase/migrations/20261216170000_tenancy.sql:278-287`; `20261216180000_role_change_fixes.sql:32-37`
- **Reproduce:** an admin creates an invite; the owner demotes them; list invites; redeem; re-promote; redeem.
- **Expected:** demotion withdraws the invite for good. **Observed:** it stays listed as open, redeeming
  gives 410, and after re-promotion it gives 200.
- **Impact:** low. An owner cannot tell which links are dead, and an old link can come back.
- **Minimal fix:** in `set_member_role`, set `revoked_at` on that person's unused invites when they stop being a manager.

### F6 (P3): The invite page does not say what you are joining

- **Where:** `src/components/app/redeem-invite.tsx:45-54`
- **Observed:** it shows your own email, but not the practice, client or role. Nobody can leave a practice afterwards.
- **Impact:** someone could be led to join a stranger's practice and later upload files into it. Joining
  also shows that practice's managers their name and email.
- **Minimal fix:** a `POST` preview that takes the token and returns the practice name and role.

### F7 (P3): No limit on practices, clients or invites per person

- **Where:** `src/app/api/firms/route.ts:9`; `create_firm`, `create_workspace`, `create_invite`
- **Observed:** from the code, there is no cap. I did not flood the shared database to prove it.
- **Impact:** one free account could fill the 500 MB database. The report says only sign-in and sign-up are limited.
- **Minimal fix:** count checks inside the three functions. Phase 2 uploads need the same.

### F8 (P3): Gaps in the tests

I removed one protection at a time and ran the project's own tests (see [Mutation checks](#mutation-checks)).
These removals went unnoticed:

| Removed or changed | Is the live behaviour right? |
|---|---|
| Lock that stops a demotion racing a write (`require_manager`, `for share`) | Yes. I forced the race: the write waited 4.8 s, then got `PD403`. |
| Seven-day invite expiry, changed to 700 days | Yes, the live function and table match the repository |
| Filter hiding used and expired invites from the list | By reading only |
| Rule that an invite for a different role is refused to an existing member, when it names a client | By reading only |
| Auth server outage reported as 503 rather than 401 | By reading only |

**Minimal fix:** add tests for the first two.

### F9 (P3): The documents are wrong or silent in places

| Where | Problem |
|---|---|
| `docs/reports/phase-1-implementation.md:55` | Says 4 of 4 scheduled runs. The database holds **5 of 5**, all HTTP 200. Harmless undercount. |
| `docs/reports/phase-1-implementation.md:80` | Reports the misread handwriting on the rotated JPEG, but not that the model also changed **printed** text: "support matching detached pages." became "support matching delayed progressview". "13 of 13" covers only the facts chosen for checking. |
| `README.md:4` | Says firms correct what was read. The design lists manual correction as a non-goal. |
| `README.md` | The brief asks for the tools and APIs relied on. None are listed yet. Needed by submission. |

The second row matters for Phase 3: a page can score 100% on its table and still contain invented text.

### F10 (P3): Dependencies

- **Where:** `package.json:22,29,33`; `next.config.ts:8`
- `shadcn` is a command-line tool, listed as a runtime dependency for one CSS import. It brings in 201 packages.
- `pdfjs-dist` and `@napi-rs/canvas` have no importing code now that the smoke test is gone. Both are
  approved for later phases, so this is early rather than wrong.
- **Minimal fix:** copy the CSS that is used, or move `shadcn` to `devDependencies`.

### F11 (P3): Leftovers outside the repository

- At least three old deployments still contain the smoke endpoints. Without a Vercel sign-in, all three redirected me to Vercel's login.
- `JOB_RUNNER_SECRET` is set in Vercel but no current code reads it.
- **Minimal fix:** the account owner deletes the old deployments. Use a new secret when the job runner ships.

### F12 (P3): Small interface risks

- `src/components/app/members-table.tsx:43-49`: choosing a role applies it at once and silently clears that
  person's client assignments. Picking the wrong option and changing it back loses them.
- There is no `error.tsx`, so a database or Auth outage should show the framework's default error page.
- **Minimal fix:** confirm role changes and say that assignments will be cleared; add one error page.

## Requirement coverage

| Phase 1 requirement | Implementation | Tests | Status |
|---|---|---|---|
| Next.js, strict TypeScript, Tailwind, shadcn, Zod, ESLint, Vitest | `package.json`, `tsconfig.json`, `eslint.config.mjs` | CI `checks` | Met |
| Request-scoped, browser and server-only clients | `src/lib/supabase/{server,browser,admin}.ts` | Bundle secret check in CI | Met |
| Validated environment, `.env.example`, `.gitignore` | `src/lib/env.ts`, `env.server.ts` | None | Met |
| CI without production credentials | `.github/workflows/ci.yml` | Two runs read | Met |
| Six tables, row-level security, revoked grants | `20261216170000_tenancy.sql` | `database.test.ts` [1] to [11] | Met |
| Composite keys stop cross-firm links | `tenancy.sql:60-89` | [10] | Met |
| `requireUser`, `requireFirm`, `requireWorkspace`, `requireRole` | `src/lib/auth/guards.ts` | `app.test.ts` status codes | Met, see F2 |
| Consistent 401, 403, 404 | `src/lib/http/`, `src/lib/auth/page.ts` | `app.test.ts` | Met |
| Private storage foundation | `20261216170100_storage_and_scheduler.sql` | [14] | Met |
| Sign-up, sign-in, sign-out | `src/app/(auth)`, `api/auth/signout` | Sign-out tested; forms not | Met |
| Practices, clients, switching, assignment | `src/app/(app)`, `api/firms`, `api/workspaces` | [2] to [5] | Met |
| Invites: random, hashed, expiring, single-use, concurrent | `src/lib/invites/token.ts`, `redeem_invite` | [12], [13] | Met, see F5, F8 |
| No membership by email; no owner escalation | No email lookup exists; `set_member_role` | [11] | Met |
| No shared caching | `src/lib/http/route.ts:10`, dynamic pages | [15] | Met |
| Deployment, scheduler and render smoke tests, then cleanup | `b51b1e3`, removed in `f6ef69b` | Evidence below | Met |
| OCR sample with model, calls and latency | Saved responses | Regraded below | Met; quota unknown |
| HLD and LLD, built and planned kept apart | `HLD/`, `LLD/` | | Met, see F2 |

**Missing:** nothing required for Phase 1. **Scope creep:** none. `index_version` and the PDF packages are
early but approved. **Undocumented architecture changes:** none; both changes are in the implementation report.

## Security boundaries verified

| Boundary | How I checked it |
|---|---|
| Who the caller is | `getUser()` asks the Auth server. Forged cookies and unsigned (`alg: none`) tokens got 401. No route takes the caller's id from a request. |
| Every API route and the main pages, every role | 154 combinations on the live site, including other firms' ids. All matched expectations, and no refused response contained a hidden name. |
| Server key | Not in the local bundle, the 12 live sign-in page assets, or Git history. Neither are the Gemini key or demo passwords. |
| Table access | Live catalogue: `authenticated` has `select` on five tables. `anon`, `service_role` and `PUBLIC` have none. No column grants. |
| Mutation functions | All nine refused an owner, an accountant, an outsider and an anonymous caller through the live API. |
| Function safety | All 15 live functions match the repository byte for byte. All are `security definer` with an empty `search_path`. |
| Other schemas | `private`, `net`, `cron`, `vault`, `auth`, `storage` and GraphQL are not reachable through the API. |
| Joined queries | Embedding clients, members and profiles returned only permitted rows. |
| Demotion | An admin's existing token lost read access at once. A write racing the demotion was refused. |
| Invites | 32 random bytes, stored as SHA-256. Eight simultaneous attempts by one person gave one success; six rivals gave one success. |
| Invite secrecy | In a browser on the live site, the token left the address bar and no request URL contained it. Supabase logs held no 64-character hash or session token. |
| Storage | Fifteen kinds of operation as a firm owner, including resumable upload, move, copy, sign, overwrite and making the bucket public. None exposed or changed anything. |
| Cross-site requests | Foreign, missing and opaque origins got 403. A forged `X-Forwarded-Host` did not help on Vercel. |

## Mutation checks

I ran the project's own test files and route handlers against its real migrations on an in-process Postgres,
in a scratch folder, and broke one thing at a time. The hosted project was not changed.

| Group | Changes | Noticed | Unnoticed |
|---|---|---|---|
| Database policies, grants, functions, constraints | 40 | 33 | 7 |
| TypeScript guards, schemas, headers, tokens | 19 | 11 | 8 |

- **Database, 7 unnoticed:** four are in F8. Removing the row lock in `redeem_invite` cannot be judged
  here, because this Postgres has one connection; by reading, the project's forced-lock test would catch it.
  The last two only change an error code, and I confirmed the right code (404 and 409) on the live site.
- **TypeScript, 8 unnoticed:** six removed a route's role check, and the database function still refused with
  the same 403. That is the second layer working. One is the outage case in F8. One was an artificial
  backdoor that no ordinary test would look for.
- **Not covered:** Storage policies and real page rendering, which this setup cannot imitate.

My first two runs of this had errors in my own harness. The numbers above are from the corrected runs.

## Deployment evidence

| Claim | Where verified | Result |
|---|---|---|
| Live app works | Deployed, by me | Health 200. All 48 integration tests pass against it. |
| Live code matches the repository | Deployed, by me | 9 of 12 page assets are byte-identical. The other three differ in Vercel's toolbar code, font hashes and minor build output. Server code cannot be compared directly. |
| Scheduler reached Vercel | Deployed, records still in the database | 5 scheduled runs, 5 responses with HTTP 200, 5 different Vercel request ids |
| Worker refused bad credentials | Session record only | 401 for missing, wrong and malformed secrets. The endpoint is gone, so I could not repeat it. |
| PDF page rendered on Vercel | Session record and saved images | 3 of 3 on Node 24.24.0, 1191 × 1684, same hash as the local render. Not repeated. |
| Smoke pieces removed | Deployed, by me | Endpoints 404; 0 jobs, 0 Vault secrets, 0 files, 0 leftover functions |
| OCR accuracy | Saved responses, regraded by me from the images | Table scores confirmed: 56/56 twice, 12/12, 112/112 twice. See F9 for the printed-text error. |
| OCR call count | Session record | I located 22 of the 23 reported calls: 5 answered, 13 overloaded, 4 timed out. |

## Commands

| Command | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run lint` | Pass, 0 warnings |
| `npm test` | 24 passed |
| `npm run build` | Pass |
| `npm run test:integration`, local build | 48 passed |
| `npm run test:integration`, live site | 48 passed |
| `npm audit` | 0 vulnerabilities, including development packages |
| CI for `a703ef6` and `92ca498` | Both passed. For `a703ef6` I read the counts: 24 unit and 48 integration, after applying all four migrations to an empty database. |
| Generated database types against the live schema | Identical |
| Supabase security advisor | 2 notices: `invites` has no policy (intended) and leaked-password checking is off |
| My attack scripts, live site | 81 checks, 6 flagged: F1, F3, F4 twice, F5, and one harmless (a planner row estimate that reveals nothing) |

## Not verified

| Item | Reason |
|---|---|
| Gemini's daily quota, and whether the key is on the free tier | Only the AI Studio dashboard shows it. I made no model calls. |
| The sign-up, client and member forms, clicked through in a browser | I read the code and tested the same actions over HTTP. The walk-through in the report is unconfirmed. |
| Changing your email to one you do not own | Supabase rejected my reserved `.example` test address, so this is inconclusive. Anyone can already sign up with any address, which is documented. |
| Vercel's own request logs | Not inspected for tokens. By reading, the app logs only a request id, path and error name. |
| Behaviour under load | Not tested |

## Effects of this review

- **A mistake, corrected:** one of my setup commands ran in the repository instead of my scratch folder. It
  overwrote `package.json` and `vitest.config.mts` and added four files. I restored both from `HEAD` and
  moved the four out within minutes. `git status` was clean afterwards, and nothing was committed or deployed.
- My test accounts, practices and files were deleted. The database is back to 2 practices, 5 demo accounts and 0 files.
- `npm run build` refreshed the ignored `.next` folder. This report is the only file added.

## Before Phase 2

1. Decide F2 before writing `requireDocument`.
2. Confirm the Gemini tier and daily limits in AI Studio.
3. Schedule F1 ahead of the first screen that shows document text.
4. Carry F4 and F7 into the upload design: filename rules and per-firm limits.
