# Phase 5 integration and release

## Release

- Deployed commit: `16818a3e2ff8c733dad81a5167c73dcdc6652f7a` on `main` (this report is committed after it).
- Integration: Codex's uncommitted work was checkpointed as `95bc0cb` on `codex/phase-5-frontend`. It
  fast-forwarded onto `main` at the accepted `33876d8`; there were no conflicts and no Phase 4 change was touched.
  Later commits: `0ecca6b`, `2c1a208`, `ba24536`, `aa4fbb3`, `faa4dc4`. Pushed normally, without force. The
  repository stays private.
- No migrations. Hosted migrations still end at `20261218080000_chat_helpers_definer.sql`. Only Supabase
  project `uklwdmjdqydhudikczws` is used.
- Vercel production: deployment `practice-desk-1matz34ar-prachis-projects-180dd93b.vercel.app`, status Ready,
  aliased to https://practice-desk-sable.vercel.app (17 Dec 2026, 16:21 IST). Deployed manually with
  `vercel deploy --prod`.

## Checks actually run

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass (0 warnings) |
| `npm test` | 179 passed, 1 skipped (20 files, 1 skipped) |
| `npm run build` | pass |
| `npm run test:integration` | not run locally (`.env.local` targets the hosted database). Run by CI against CI's own local Supabase |
| GitHub Actions CI on `faa4dc4` | success: `checks` and `security` jobs |

Local browser runs used Codex's disposable Docker Supabase stack, never the hosted one. They ran on a
production build with saved OCR responses, a deterministic chat provider, and all other outbound network
blocked. No live Gemini calls were made in Phase 5.

- **Screen suite, 12/12 passed.** Covered:
  - Landing links and CSP nonce, sign-in, overview drill-down, document search and filter.
  - Inspector warnings, Export JSON, zoom and source links.
  - Supported answer, fresh then reused cache, evidence, and citation to page 13 of 24.
  - Team rows; responsive overflow at 1280, 768 and 390 px.
  - Document-scoped chat; distinct unverified and provider-outage states.
  - Same-firm unassigned and cross-firm 404s; a pending question dropped on scope switch.
  - A superseded pinned citation refusing to open the new reading.
- **Workflow suite.** Passed:
  - Duplicate notice ("Already here as … Nothing was added.").
  - A damaged PDF fails with its reason and offers owners Retry; client users see no Retry and get 404 on the
    team page.
  - The accountant sees only assigned clients and no manager actions.
  - The invite link is created with a `#` fragment and withdrawn; a role change asks for confirmation.
  - Sign out redirects to sign-in.
  - Upload to Ready failed once because the test set the file before hydration. With a hydration wait, the upload
    showed "Uploaded" and the worker published it as Ready in 1.2 s.
- **Browser console:** no errors other than the expected 404 responses for refused routes. No blocked outbound
  requests.

## Production smoke (17 Dec 2026)

- **HTTP checks:**
  - `/api/health` returns `{"ok":true,"database":"reachable"}`.
  - `/`, `/signin` and `/signup` return 200.
  - `/firms` and `/w/<id>` return 307 to `/signin`; an unauthenticated workspace API call returns 401.
  - CSP is `script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'`, `font-src 'self'`,
    with no `unsafe-inline` or `unsafe-eval`.
- **Real browser (Playwright):** landing, sign-in and sign-up at 1440 and 390 px. Each rendered its heading in
  Geist, with no horizontal overflow and no console or CSP errors. Screenshots: `production-landing.png`,
  `production-signin.png`.
- **Not checked in production:** the five signed-in screens. Claude may not sign in on a production host, so
  overview, documents, inspector, chat and team were verified only in the local browser runs above. No live
  model call or production upload was made.

## Screenshots

`docs/reports/phase-5-screenshots/`: `01-landing`, `02-authentication`, `02b-signup`, `03-practice-overview`,
`04-client-documents`, `05-document-inspector`, `06-evidence-chat` and `07-team-management` at 1440×900. Also
`*-1280`, `*-768` and `*-390` variants; `upload-*` and `team-*` workflow states; and the two production captures.

## Remaining limitations

- Signed-in production screens still need a manual browser check by Prachi.
- Tables at 390 px scroll horizontally without a visual cue. The sidebar shows the email, not the display name.
- Evidence passages keep the source's line breaks.
- Codex's worktree, branch and Docker stack (`practice-desk-phase5`) are still in place. Codex's `next start` on port
  3165 is still running. Neither was stopped, because Claude did not start them.

## Verdict

**Released.** All required local checks and CI passed, and the review left no Critical or High findings.
Production is healthy. Phase 6 not started.
