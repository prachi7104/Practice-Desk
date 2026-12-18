# Phase 5 implementation — Oxford Blue redesign

Base: accepted Phase 4 `33876d8` (application code `2c171e4`). Hosted migrations unchanged (through
`20261218080000_chat_helpers_definer.sql`). No migrations, API routes, RPCs, grants, CSP or worker changes.
Final commit and deployment: see `phase-5-integration.md`.

## What Codex had implemented (uncommitted when its usage limit hit)

Recovered from the `codex/phase-5-frontend` worktree (a separate local worktree):
49 changed or new files, checkpointed unmodified as `95bc0cb` and fast-forwarded onto `main`. The worktree,
its branch and its disposable local stack were left in place.

- Exact Oxford Blue tokens (`src/app/oxford-blue-tokens.css`), self-hosted Geist and Manrope (`src/app/fonts`, OFL
  licences included, no remote font requests), Lucide icons.
- Shared `AppShell` (navy sidebar or full-width context bar, mobile menu), `PracticeSwitcher`, `Wordmark` and
  original geometric artwork (`src/components/brand/artwork.tsx`), `MetricCard`, `DocumentsTable`.
- All seven screens rebuilt on the existing routes, plus the signup, invite, error and not-found pages.
- Overview aggregates from authorized reads only (`src/lib/documents/overview.ts`, `summary.ts`): Ready % of
  accessible documents, mutually exclusive lifecycle counts, review as an independent flag, assigned clients only.
- Inspector tabs (Fields / Line items / Transcription / Warnings) and chat research layout (history, answer,
  source evidence) with route helpers in `navigation.ts` and `chat-view.ts`.
- Four new unit test files and a disposable local test stack (Docker Supabase `practice-desk-phase5`,
  saved OCR replay, deterministic chat provider, outbound network blocked).

## What Claude completed

- Recovered, checkpointed and verified Codex's work (typecheck, lint, unit tests, local browser suite).
- Fixed the Sign out button and the context-bar client switcher, which rendered as blank white boxes: the navy
  rules sat in `@layer components` and lost to the button and select background utilities (`globals.css`).
- Warning amounts now display grouped in the document's own currency (`₹2,73,877.48`) with their exact
  precision (`src/components/inspector/amount.ts`, unit-tested). Export JSON keeps the raw values.
- Extended the local browser suite to all seven screens at 1440, 1280, 768 and 390 px, and added upload,
  duplicate, failure/retry, role-gating, invite and role-confirmation workflows.

## Route mapping

| Reference | Route | Screenshot |
|---|---|---|
| 01 Landing | `/` | `phase-5-screenshots/01-landing.png`, `landing-768.png`, `landing-390.png` |
| 02 Authentication | `/signin`, `/signup`, `/invite` | `02-authentication.png`, `02b-signup.png`, `signin-768.png`, `signin-390.png` |
| 03 Practice overview | `/firms/[firmId]` | `03-practice-overview.png`, `overview-1280/768/390.png` |
| 04 Client documents | `/w/[workspaceId]` | `04-client-documents.png`, `documents-1280/768/390.png`, `upload-*.png` |
| 05 Document inspector | `/w/[workspaceId]/documents/[documentId]` | `05-document-inspector.png`, `inspector-1280/768/390.png` |
| 06 Evidence chat | `/w/[workspaceId]/chat` | `06-evidence-chat.png`, `chat-1280/768/390.png` |
| 07 Team management | `/firms/[firmId]/members` | `07-team-management.png`, `team-1280/768/390.png`, `team-invite-dialog.png`, `team-role-confirm.png` |

Screenshots use the disposable local stack with synthetic users (`@example.test`) and the synthetic UBI fixtures.
No invite link or credential appears in any screenshot.

## Material visual deviations (all deliberate)

- Values, names and counts are real data, so they differ from the mockups (for example, the arc shows the
  actual Ready share and only the segments that exist).
- The landing evidence card reads "Source-linked evidence", not "Evidence verified": the app links claims to
  source wording but does not claim independent verification.
- The sidebar profile shows the signed-in email rather than a display name (the shell is given the email only).
- The inspector header adds Open original and Read again beside Export JSON; Warnings lists every real
  warning, not one card.
- Chat shows each supported claim with its own citation card, plus real cache labels ("Reused retrieval",
  "Reused answer"); evidence text keeps the source's line breaks.
- At 390 px, the sidebar becomes a menu, chat panels and inspector panes stack, and the documents and team tables
  scroll horizontally inside their card.
