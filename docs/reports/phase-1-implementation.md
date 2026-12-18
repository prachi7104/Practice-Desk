# Phase 1 report

16 December 2026. Phase 1 is complete. Corrected on 17 December after the [review](phase-1-review.md):
the scheduler count, what the OCR scores cover, and the password and token limits.

| | |
|---|---|
| Live app | https://practice-desk-sable.vercel.app |
| Repository | https://github.com/prachi7104/Practice-Desk (private for now) |
| Branch and commit | `main`, code at `a703ef6`. Later commits change documentation only. |
| Supabase project | `practice-desk` (`uklwdmjdqydhudikczws`), free plan, Mumbai |
| Vercel project | `practice-desk`, Hobby plan, functions in Mumbai (`bom1`), Node 24 |
| CI for `a703ef6` | [Passed](https://github.com/prachi7104/Practice-Desk/actions/runs/49858687600) |

## What works

Sign-up, sign-in, sign-out, creating a practice, adding clients, switching between them, changing
roles, assigning people to clients, and creating, withdrawing and accepting invite links. I also
walked through sign-up, practice, client, invite and acceptance as two people in a real browser.

## Architecture and decisions

One Next.js 16 app on Vercel and one Supabase project, as approved. See the [HLD](../../HLD/README.md)
and [LLD](../../LLD/README.md).

| Decision | Reason |
|---|---|
| Cache Components switched off | Pages that read the session render per request, so there is no shared page cache to leak through |
| The server key has no table access either | It can only run named functions, so a coding mistake cannot skip the role check |
| Creator is the only owner | Ownership can't be granted, transferred or removed, which removes a whole class of escalation |
| Invite token sits after `#` in the link | Browsers never send that part to a server, so it stays out of logs and referrers |
| Changing a role clears client assignments | Old access can't survive, or return after a later demotion |

## Database

Four migrations: `tenancy`, `storage_and_scheduler`, `move_pg_net`, `role_change_fixes`.

- **Tables:** `profiles`, `firms`, `firm_memberships`, `workspaces`, `workspace_memberships`, `invites`.
- **Grants:** `authenticated` has `select` on the first five. No other Data API role has any table access.
- **Policies:** five, all read-only. `invites` has none, deliberately.
- **Writes:** nine functions, executable only by `service_role`. Seven re-check the caller's role under a
  lock in the same transaction. `create_firm` and `redeem_invite` need no existing role.
- **Storage:** private `documents` bucket, 10 MB, PDF, PNG and JPEG, no user policies.

Supabase's security advisor reports two items. `invites` has no policy, which is intended.
Leaked-password checking is off; I have not enabled it.

## Deployment smoke tests

All ran on the deployed app. The temporary code is in commit `b51b1e3` and was removed in `f6ef69b`.

| Check | Result |
|---|---|
| Server reaches Supabase | Pass. `/api/health` returns `reachable`. |
| `pg_cron`, `pg_net`, Vault | Pass. Versions 1.6.4, 0.20.4 and 0.3.2. |
| Scheduler calls a Vercel function | Pass. 5 of 5 one-minute runs, all HTTP 200, on 5 separate invocations. This first said 4 of 4. |
| Scheduler delay | 385 ms on average and 636 ms at most, from the database sending to the function recording |
| Runs without a browser | Pass. `pg_cron` starts each request from the database; Vercel returned its own request ids. |
| Rejects callers without the secret | Pass. Missing, wrong and malformed credentials all got 401 on both endpoints. |
| Renders a scanned PDF page | Pass, 3 of 3. 1191 × 1684 PNG, page content checked by eye on the identical local render. |
| Render time | 770 ms on the first call, then 271 and 328 ms. Memory 161 to 172 MB. |
| Native canvas package on Linux | Pass. Output is byte-identical to the Windows render. |
| Temporary pieces removed | Pass. 0 scheduled jobs, 0 Vault secrets, 0 stored files, 0 leftover functions, endpoint returns 404. |

The first round ran on Node 26, because an older setting overrode the version pin. The app now pins
Node 24, and the render was repeated on Vercel under 24.24.0: 3 of 3 passed, with identical output, in
660, 276 and 270 ms. That used two separate, uncommitted deployments that were never given the live
address. They still exist, behind Vercel sign-in, because deleting them needs the account owner.

## OCR

Each image was sent once per model with the same general prompt, which named no vendor or expected
value. The expected values were typed from the images before any call. "Cells" counts table cells that
match exactly, ignoring only letter case and spacing.

| Image | Model | Cells | Other printed facts checked | Handwriting | Time |
|---|---|---|---|---|---|
| Cedar handwritten log | `gemini-3.5-flash-lite` | 56 of 56 | 6 of 6 | Note correct; scribble marked unreadable | 4.1 s |
| Cedar handwritten log | `gemini-3.8-flash` | 56 of 56 | 6 of 6 | Note correct; scribble marked unreadable | 59.6 s |
| Scanned PNG | `gemini-3.5-flash-lite` | 12 of 12 | 7 of 7 | **Missed "Recheck freight"**; scribble marked unreadable | 2.5 s |
| Rotated JPEG | `gemini-3.5-flash-lite` | 112 of 112 | 13 of 13 | **Wrong**: "hold progressview" for "hold for review", marked legible | 5.5 s |
| Same invoice, upright PNG | `gemini-3.5-flash-lite` | 112 of 112 | 13 of 13 | Correct | 7.1 s |

**These scores do not mean the whole page was right.** They cover the table cells and a short list of facts I
chose. On the rotated JPEG the model also changed printed text outside that list: "support matching detached
pages." became "support matching delayed progressview". A page can score 100% on its table and still contain
invented words.

It copied the scanned invoice's printed total of 3,250.00 as shown, although the rows add up to 3,240.00.

**Calls:** 23 recorded: 5 answered, 13 returned 503 "high demand" and 5 timed out. One more may have
been in flight when a batch was stopped. No call returned a quota error, so the daily limit is unknown.

| Model | Answered | Failed |
|---|---|---|
| `gemini-3.5-flash-lite` | 4 | 3 |
| `gemini-3.8-flash` | 1 | 5 |
| `gemini-4-hydrogen` | 0 | 10 |

**What this means for Phase 2**

- Use `gemini-3.5-flash-lite` for scans. It was accurate on tables and the only dependable one tonight.
- Straighten pages before reading them. Upright, the same note was read correctly. The model's own
  rotation answer was wrong (270 instead of 90), so it can't be trusted to choose the turn.
- A model calling a word legible is not evidence. Handwritten notes need a review flag.
- Overload is normal. Jobs need retries with delays and a visible "waiting" state, never "not found".

**Limits:** one attempt per image on one evening. The handwriting is a tidy, font-like script, so messy
real handwriting may do worse. The other image-only pages were not sent, to save quota. Google lists all
three models as free, but the API does not say whether this key's project has billing enabled.

## Commands

| Command | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run lint` | Pass, 0 warnings allowed |
| `npm test` | 24 passed, 0 failed |
| `npm run build` | Pass |
| `npm run test:integration`, local build | 48 passed, 0 failed |
| `npm run test:integration`, live site | 48 passed, 0 failed |
| `npm run test:integration`, CI on an empty database | 48 passed, 0 failed |
| `npm audit --omit=dev --audit-level=high` | Pass |

The live run was repeated on the final deployment, after the smoke endpoints were removed. Earlier runs had
failures. All were faults in the tests or CI setup: ambiguous assertions, a lock held past the
8-second statement limit, a lockfile missing Linux packages, and differing CLI output.

## Security test matrix

Attacks use ordinary signed-in sessions with the public key. Each run creates and deletes its own users.

| # | Requirement | Tested through | Result |
|---|---|---|---|
| 1 | Fresh sign-up has no access, whatever its metadata claims | Database | Pass |
| 2 | Creating a practice makes its creator the owner | Database, HTTP | Pass, see note |
| 3 | Owners and admins reach every client in their firm | Database, HTTP | Pass |
| 4 | Assigned accountants and clients reach theirs | Database, HTTP | Pass |
| 5 | Unassigned accountant refused in the same firm | Database, HTTP | Pass |
| 6 | Other firms refused | Database, HTTP | Pass |
| 7 | Direct reads follow row-level security | Database | Pass |
| 8 | Direct writes refused | Database, permission catalogue | Pass |
| 9 | Privileged functions refused to users | Database | Pass |
| 10 | Cross-firm links refused by the schema | SQL as the database owner | Pass |
| 11 | People without the role can't assign roles or members | Database, HTTP | Pass |
| 12 | Expired, unknown, withdrawn and reused invites refused | HTTP | Pass |
| 13 | Concurrent redemption admits one person | HTTP, plus a forced lock queue | Pass |
| 14 | Storage not readable or writable | Storage API | Pass |
| 15 | Nothing cached or stale across users | HTTP | Pass |

Note on 2: both inserts happen in one database function, so they succeed or fail together. The tests
cover success and an unknown creator, not a failure between the two inserts.

## Independent review

A separate reviewer read the code without changing it and reported 0 high, 2 medium and 10 low findings.

| Finding | Outcome |
|---|---|
| Role changes kept old client assignments (medium) | Fixed and tested |
| Two permission checks were untested (medium) | Tests added |
| Sign-out could fail silently; an outage looked like being signed out; cookies lacked `Secure` | Fixed, no dedicated tests |
| Possible self-deadlock; misleading error on simultaneous joins | Fixed, no dedicated tests |
| Narrow grant, lock and header tests; no check for secrets in the browser bundle | Added |
| Misleading rollback test title | Corrected |
| No `script-src` content policy | **Open.** Do it before showing document text. |

## Blockers and limits

- Gemini's free tier was often overloaded during testing, and its daily limit for this key is unknown.
- Email addresses are not verified. Invites never rely on them. Production needs verification.
- No ownership transfer, member removal or audit log.
- Session cookies are readable by scripts, because sign-in runs in the browser.
- At this point a password could be changed without giving the old one. Fixed in Phase 2.
- A copied access token works against the Data API for up to an hour after sign-out.
- Rate limiting covers Supabase sign-in and sign-up only.
- Integration tests use the same Supabase project as the demo data. They delete only their own users,
  but an interrupted run can leave test accounts behind.

## Changes from the design

| Design | Built | Reason |
|---|---|---|
| Local Supabase in Docker | Hosted project, plus a throwaway one in CI | The laptop lacks the memory |
| Service role writes tables | Service role runs functions only | Stricter, and the role check joins the write |

## Files

All of them are new; the repository was empty. App code is in `src/`, migrations in `supabase/`, tests in
`tests/`, the demo seed in `scripts/`, CI in `.github/`, and documents in `docs/`, `HLD/` and `LLD/`.

Outside the repository: the Supabase and Vercel projects were created, and the Supabase project
`skillsync-guest-demo` was paused with Prachi's agreement to free a slot. Its public demo is offline
until it is restored. Vercel still holds an unused `JOB_RUNNER_SECRET`, which the Phase 2 job runner needs.

## Before Phase 2

1. Acceptance of this report.
2. Confirm in Google AI Studio that the key's project is on the free tier, and note its daily limits.
3. Add `GEMINI_API_KEY` to the Vercel project when the first code that uses it ships.
4. Add a `script-src` policy before rendering document text.
