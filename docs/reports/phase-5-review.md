# Phase 5 review — Oxford Blue redesign

Scope: `git diff 33876d8..HEAD -- src tests`, the seven screenshots and the local browser runs. A fresh
review subagent read the diff and screenshots read-only; Claude verified each finding in code before acting.

## Verdict

**PASS WITH NON-BLOCKING FINDINGS.** No Critical or High findings.

## Security (no regressions found)

- Every page still runs `guardPage(requireFirm | requireWorkspace | requireDocument)` first. The members page
  keeps `requireRole`. No `loading.tsx` was added.
- `src/lib/documents/overview.ts` reads through `createServerSupabase()`, so row-level security applies. It is also
  limited to the user's accessible workspace list, so counts and names of unassigned clients cannot leak.
  `summary.ts` is pure.
- No new admin-client use, no `dangerouslySetInnerHTML`, no inline styles. `csp.ts`, `proxy.ts` and
  `next.config.ts` are unchanged, so the production script and style policy is still nonce-only. Fonts are
  self-hosted.
- The invite link is held only in dialog state and sent with `#`, never `?`. Redemption still posts the token in
  the request body.
- Browser runs: same-firm unassigned and cross-firm documents, chat and export endpoints return 404. Client
  users get 404 for the team page and see no Retry button.

## Findings and outcome

| # | Severity | Finding | Outcome |
|---|---|---|---|
| 1 | Medium | Settings nav item did nothing: the section used `:target`, which `<Link>` navigation never sets | Fixed: section always shown to managers |
| 2 | Medium | Health arc drew failed documents in the review amber with no legend (colour-only, misleading) | Fixed: error tone plus a visible Ready / Processing / Failed count legend |
| 3 | Low | Greeting used the server clock (UTC on Vercel) | Fixed: client clock, neutral "Welcome back" on the server render |
| 4 | Low | Chat answer hides briefly when the window regains focus | Kept: the same Phase 4 stale-history safeguard, so a superseded answer is never shown |
| 5 | Low | Inspector replaced the lifecycle badge with "Needs review" | Fixed: both badges shown |
| 6 | Low | Tables at 390 px scroll horizontally with no visual cue | Deferred: horizontal scroll is allowed by the spec |
| 7 | Low | Sidebar shows the email, not the display name | Deferred: documented deviation |

Found and fixed by Claude before the review:
- The Sign out button and the context-bar client switcher rendered as blank white boxes.
- Warning totals were shown as raw decimals.
- An orphaned old header component was removed.

## Fidelity

Composition, palette, Manrope/Geist typography, layered-square, arc and invoice artwork, the navy sidebar and
context bar, and the three-column chat match the references. Deliberate deviations are listed in
`phase-5-implementation.md`. No mockup values are hard-coded. All counts, names, amounts, answers and
citations come from the database.

## Not covered

- No live Gemini call: chat and OCR used saved responses and a deterministic local provider.
- Keyboard-only and screen-reader passes were not run end to end. Labels, focus styles and the skip link were
  checked in code.
- Switching firm or client mid-upload was not exercised in a browser. In code, the document manager is keyed
  by workspace and cancels in-flight transfers on unmount, as it did in Phase 4.
