# Retrieval handoff: what Phase 3 provides

For whoever builds search, grounded answers, citations, caching and chat (Phase 4). Everything here describes
code and database objects that exist at the checkpoint below. Where something is missing or may still change,
it says so.

## Checkpoint

| | |
|---|---|
| Code checkpoint | `261207f390d5ca45447bd7042af8f92819e87a65` (extraction, facts, passages, inspector, export, tests) |
| Plus | `325aa94098b5f950614042855119eb334d108d04`: `reserve_chat_call`, the chat share of the model budget |
| Branch | `main` on GitHub. Start a worktree from `325aa94` or later. |
| Hosted database | Phase 3 migrations up to `20261218030000_chat_calls.sql`, then Phase 4's `040000`–`060000` and `20261218070000_review_count.sql`. |
| Production | Phase 3 was deployed at `d35a2d6`. Phase 4 was integrated into `main` afterwards; see `docs/reports/phase-4-integration.md`. |

This page describes what Phase 3 handed over. Statements marked "at the checkpoint" were true then and have since been resolved.

## Pages: `public.document_pages`

One row per page and generation. The primary key is `(document_id, generation, page_no)`. `page_no` counts from 1.

| Column | Meaning |
|---|---|
| `firm_id`, `workspace_id`, `document_id` | Tenant keys. A composite foreign key ties them to `documents`. |
| `generation` | Which reading of the document this page belongs to. See "Published generation" below. |
| `method` | `text` (taken from the PDF), `vision` (read by the model from a picture), `mixed` (both) |
| `extractor` | e.g. `pdfjs-layout/2` or `pdfjs-layout/2 + gemini-3.5-flash-lite/1` |
| `width`, `height` | Size of the page as displayed upright (PDF points or pixels). |
| `rotation` | Clockwise turn (0/90/180/270) that makes the original upright. Boxes refer to the upright page. |
| `content` | `PageContent`, below. |
| `warnings` | `PageWarning[]`: `blank_page`, `signature_not_read`, `unread_area`, `box_dropped`, `orientation_unsure`, `picture_skipped`, each with an optional `line` and `box`. |

`PageContent` (`src/lib/processing/contract.ts`, `pageContentSchema`, `PAGE_VERSION = 2`):

```ts
{
  version: 2,
  lines:  { text: string; box: Box | null; approx?: true; hand?: true; illegible?: true }[], // reading order
  blocks: { id: string; kind: "title" | "heading" | "text" | "table" | "note"; from: number; to: number }[], // 1-based line numbers
  tables: { id; box: Box | null; approx?: true; hand?: true; header: number | null;              // header line, null for a continuation
            columns: string[]; rows: { line: number; box: Box | null; cells: (string | null)[]; boxes?: (Box | null)[] }[] }[],
}
```

* `lines` is the full transcription. Blocks and tables only point into it by line number. A table row is also
  a line, with its cells joined by tabs.
* A `null` cell means nothing was printed there. That is different from `"0.00"`.
* `illegible: true` lines hold the text `[illegible]`. Don't search them or quote them as content.
* Version 1 pages (Phase 2) hold only `lines`. `upgradeContent()` in `contract.ts` turns them into version 2
  and flags them as `outdated`. The hosted database has no version 1 pages at the moment.

## Source anchors and boxes

* `Box = [x, y, width, height]`, each a fraction from 0 to 1 of the upright page, measured from the top left.
* `approx: true` means a model estimated the box (scans and photos). Show these as approximate.
* A `box` can be `null` when the place isn't known. The page and line still are.
* An anchor in extraction data is `Source` (`src/lib/extraction/schema.ts`):
  `{ page, line: number | null, box: Box | null, approx?: true, text }`. `text` is that line, cut to 300 characters.

**Chunks store no box.** To find one for a citation, read `document_pages.content.lines[line_start - 1 .. line_end - 1]`
for the same `(document_id, generation, page_no)` and take the union of their boxes. If any of them is `approx`,
the union is approximate too.

## Passages: `public.chunks`

Built by `buildPassages(pages, extraction)` in `src/lib/processing/passages.ts`. The primary key is `(document_id, generation, seq)`.

| Column | Meaning |
|---|---|
| `seq` | 1, 2, 3 … with no gaps (the database checks this at publish) |
| `page_no`, `line_start`, `line_end` | A passage stays on one page and covers lines `line_start..line_end` of that page's `content.lines`. |
| `kind` | `text`, `clause` (text under a numbered heading), `rows` (table rows), `annotation` (handwritten or added note), `fact` (a sentence made from extracted fields, e.g. "The seller's GSTIN on this invoice RM-071 is 05… (Arcbeam Rolling Works).") |
| `section` | The headings above the passage, outermost first, joined with ` › `, e.g. `01. Scope and definitions › 1.1 Applicability`. `null` when there are none. They carry over from one page to the next. |
| `text` | Up to about 900 characters. A `rows` passage starts with its column names (`A \| B \| C`) followed by one row per line, so each passage makes sense on its own. |
| `search` | `to_tsvector('english', coalesce(section,'') \|\| ' ' \|\| text)`, generated, with a GIN index |

Limits: 2,000 passages per document, 8,000 characters each.

Running headers and footers (the same words on at least 3 pages, ignoring numbers) appear only at their first occurrence.

**Section and clause identifiers.** There is no separate clause id. The parent section is the `section` string. A
clause number, when there is one, starts the last part of that string (`1.1`, `Section 4`, `Clause 7`). The
list of headings with their places is `extraction.sections` (`{ number, title, source }`).

## Extraction: `public.extractions`

One row per `(document_id, generation)`. `type` is the document type. `data` is `Extraction` (`extractionSchema`,
`EXTRACTION_VERSION = 1`):

* `type`: `invoice | credit_note | gst_registration | gst_register | agreement | notice | other`
* `title`, plus `Field = { value: string | null; review: boolean; source: Source | null; by?: "model" }`. A `null`
  value means not stated. Amounts are decimal strings without thousands separators (`"-2102.76"`).
* `parties[]`: `{ role: seller | buyer | consignee | manufacturer | registrant, name: Field, gstin: Field }`. A
  role is only assigned when the document labels it. A seller taken from the letterhead has `review: true`.
* `references[]`: `{ label, field }` for PO, delivery note, contract and similar numbers.
* `invoice`: `{ number, date, currency, originalInvoice, items[], totals[], total }`.
  * `items[]` hold the printed cells plus `calculatedAmount`.
  * Each `totals[]` entry has a `kind`: `net | tax | charge | discount | rounding | total | page_subtotal`.
* `registration`: `{ legalName, tradeName, gstin, status, effectiveFrom, constitution }`
* `register`: `{ columns: { name, role }[], rows: { id, source, cells }[], statedRows }`. Every printed row is
  kept, so a document number can repeat.
* `sections[]`, `annotations[]` (`text: null` means unreadable), `warnings[]`: `{ code, severity: review | info,
  message, reported?, calculated?, difference?, sources[] }`

Dates are `YYYY-MM-DD` only when they are unambiguous. Otherwise the printed text is kept and `review` is set.

## Facts: `public.facts`

One row per statement, built by `buildFacts()` in `src/lib/extraction/facts.ts`, at most 1,000 per document.
The primary key is `(document_id, generation, seq)`.

`kind` (`party | identifier | reference | date | amount`), `role` (a party role, `counterparty`, `trade name`, or a
field name such as `invoice number`), `name` (for an identifier, the party it was printed beside), `value`,
`page_no`, `line_no`, `box` (jsonb `Box` or null), `review`. There is an index on `(workspace_id, lower(value))`.

Facts never assume that the same name means the same GSTIN. A seller and a manufacturer stay separate rows.

## Published generation and Ready

* `documents.status` is `queued | processing | ready | failed`. `documents.index_generation` is the published generation.
* Reading again: `retry_document` works on a failed **or a Ready** document. A Ready document stays `ready`
  with `refreshing = true` while a new generation is written. Readers keep seeing the old one until
  `publish_document` swaps pages, extraction, facts and chunks in one transaction. A failed refresh leaves
  the old generation in place, sets `error_code`, and clears `refreshing`.
* Row-level security on `document_pages`, `chunks`, `extractions` and `facts` uses
  `private.i_can_read_output(document_id, generation)`. A row is visible only when the document is `ready`,
  `generation = documents.index_generation`, and the user may open the workspace. Unpublished and old rows are
  invisible to users, so a query through `createServerSupabase()` needs no generation filter of its own.
  To read several tables consistently while a publish may happen, read `index_generation` first and filter on
  it. `getGeneration()` in `src/lib/documents/queries.ts` does this.
* New columns on `documents`, readable by users: `doc_type`, `review_count` (warnings with severity `review`),
  `refreshing`. Until `20261218070000_review_count.sql` the count included info notes too; it now counts review
  warnings only.

## `workspaces.index_version`

A `bigint` that `publish_document` increments **exactly once per publication**, in the same transaction as
the swap. That includes a refresh of a document that was already Ready. Nothing else changes it at present.
Deleting a document does not change it either, but the app has no way to delete documents. Use
`(workspace_id, index_version)` as the cache key for anything computed over a workspace's published passages.

## Authorization helpers

* `src/lib/auth/guards.ts`:
  * `requireUser()`
  * `requireFirm(firmId)`
  * `requireWorkspace(workspaceId)` looks up the firm from the workspace and needs a manager role or an assignment.
  * `requireDocument(documentId)` looks up the workspace from the document.
  * `requireRole(access, roles)`, with `MANAGERS` = owner, admin and `STAFF` = owner, admin, accountant.
  * The guards answer 404 when there is no access and 403 for a wrong role. All of them are `cache`d per request.
* `src/lib/auth/page.ts` `guardPage(fn)` does the same for pages: a redirect to sign-in, or `notFound()`.
* `src/lib/http/route.ts`:
  * `route()` handles errors and checks same origin for anything other than GET or HEAD.
  * `readJson(request, z.strictObject(...))` reads request bodies.
  * `json()` sends `private, no-store` with `Vary: Cookie`.
* Reads go through `createServerSupabase()`, so row-level security applies.
* Writes go through `security definer` functions that take `p_actor`, are executable by `service_role` only,
  and use `set search_path = ''`. They are called through `createAdminSupabase()`.
* Never take a user, firm or role from the request.

## Model provider and shared budget

* Configuration: `serverEnv()` in `src/lib/env.server.ts` gives `GEMINI_API_KEY` (optional, server only) and
  `GEMINI_MODEL` (default `gemini-3.5-flash-lite`). Only I change these on Vercel.
* `src/lib/processing/gemini.ts`:
  * `createGemini(ledger, send = fetch)` returns `{ name, look(jpeg, page, until) }`. **It only reads pictures.**
    There is no text-generation method. A chat adapter should be its own module and copy the error handling
    described below.
  * `quotaDetails(body)` is exported. It reads Google's 429 body and returns `{ perDay, seconds }`.
  * `secondsToProviderMidnight()` gives the seconds until the provider's day starts (midnight Pacific).
  * Errors: 429 is deferred (`model_quota` until Pacific midnight when the limit was per day, otherwise
    `model_busy` with Google's `retryDelay`). 5xx, a timeout or no connection is `model_busy` with a growing
    wait. Any other 4xx is `model_not_configured`, and nobody calls that model for 600 s. A blocked finish is
    `model_refused`. Bad JSON or a response that fails the schema is `model_bad_response`.
* Budget (`private.model_calls`, `private.limits`). Every call is recorded **before** it is sent. Calls that
  fail or are abandoned still count.

  | Limit | Value |
  |---|---|
  | `model_calls_per_minute` | 10 |
  | `model_calls_per_day` | 300 |
  | `model_calls_kept_for_chat` | 120 (documents can't use them) |
  | `model_calls_per_firm_per_day` | 90 (documents) |
  | `chat_calls_per_user_per_day` | 40 |
  | `chat_calls_per_firm_per_day` | 100 |

  The day starts at midnight Pacific time. A `retry_at` set by a 429 pauses that model for every caller.
* **For chat:** `reserve_chat_call(p_actor, p_workspace, p_model)` returns `(call_id, reason, wait_seconds)`.
  `reason` is one of `model_busy`, `model_quota`, `user_quota` or `firm_quota`, and `call_id` is null when the
  call was refused. It checks workspace access itself and raises `not_found` (PD404) if the actor has none.
  After the call, report its result with
  `finish_model_call(p_call, p_outcome, p_status, p_tokens_in, p_tokens_out, p_ms, p_retry_seconds)`. Outcomes
  in use: `ok`, `rate_limited`, `unavailable`, `timeout`, `unreachable`, `refused`, `blocked`, `bad_response`.
  Pass `p_retry_seconds > 0` only to pause the model for everyone, for example after a 429. Both functions are
  executable by `service_role` only, so call them through `createAdminSupabase()`.
* Chat and document reading take the same advisory lock, so the two together can't go over the minute or day limits.

## Citation URL for the document viewer

```
/w/{workspaceId}/documents/{documentId}?page={page}&line={line}&at={x},{y},{w},{h}&approx=1
```

* `page` is required. `line`, `at` and `approx` are optional. Numbers in `at` are fractions with at most 4
  decimals. Include `approx=1` only for model-estimated boxes.
* Build it with `hrefTo(source, rows)` from `src/lib/documents/place.ts` and pass `rows = 1`. Prefix
  `/w/{workspaceId}/documents/{documentId}`.
* The page shows that page of the original with the box outlined, and highlights the line in the
  transcription. Anything invalid in the address falls back to page 1 with nothing highlighted.
* The page requires the document to belong to that workspace, and answers 404 otherwise.
* The JSON export is `GET /api/documents/{id}/export`: `{ document, extraction, pages: [{ page, method, rotation, width, height, content }] }`. Every `source` in it carries `documentId`.

## Modules

**You may change freely:** new code under `src/lib/retrieval/**`, `src/lib/chat/**`, `src/components/chat/**`,
`src/app/api/workspaces/[workspaceId]/search/**` or `.../chat/**`, `src/app/(app)/w/[workspaceId]/chat/**`, and
tests for those. You may also add a link to chat in `src/app/(app)/w/[workspaceId]/page.tsx`. I won't edit that file.

**Still mine, please don't edit:**

* `src/lib/processing/**`, `src/lib/extraction/**`, `src/lib/documents/**`, `src/components/inspector/**`,
  `src/components/app/document-manager.tsx`
* `src/app/(app)/w/[workspaceId]/documents/**` and `src/app/api/documents/**`
* `next.config.ts`, `supabase/migrations/**` and `src/lib/supabase/database.types.ts`. Ask me for any migration:
  I own the hosted database, Vercel and provider settings.
* `tests/integration/jobs.test.ts`, `tests/unit/processing.test.ts`, `tests/unit/extraction.test.ts`, `tests/layouts.ts`
* `HLD/README.md`, `LLD/README.md` and the Phase 3 report. Write your own sections or report.

**Shared, coordinate first:** `src/lib/http/*`, `src/lib/auth/*`, `src/proxy.ts` (content security policy:
scripts need the request nonce, and inline `style` attributes are blocked in production), `package.json`.

## Not finished or may still change

* Extraction `version 1` may gain **optional** fields before Phase 3 ends. Existing fields won't change meaning.
* The model-assisted field step (purpose `fields`) is not implemented. No field has `by: "model"` yet.
* Chunks carry no box (see "Source anchors and boxes").
* At the checkpoint, the page image route was untested on Vercel, the fixture evaluation was unfinished and production
  ran Phase 2 code. All three are resolved: see `docs/reports/phase-3-implementation.md` (deployed, with results)
  and `evaluation/results/offline.md`.
