# Low-level design

Covers what is implemented. Planned tables and flows are listed at the end.

## Tables

| Table | Key | Notes |
|---|---|---|
| `profiles` | `id` = auth user | Filled by a trigger. The display name is user-supplied and grants nothing. |
| `firms` | `id` | |
| `firm_memberships` | `(firm_id, user_id)` | `role`; a partial unique index allows one owner per firm |
| `workspaces` | `id`, unique `(firm_id, id)` | Name unique per firm, ignoring case; `index_version` goes up by one whenever a document in it is published |
| `workspace_memberships` | `(workspace_id, user_id)` | Two composite foreign keys share `firm_id` |
| `invites` | `id` | SHA-256 of the token, role, optional workspace, expiry, used and revoked times |
| `documents` | `id`, unique `(workspace_id, sha256)` | Status, stage, failure, page progress, the published `index_generation`, `doc_type`, `review_count` (warnings of severity `review` only), `refreshing` |
| `document_pages` | `(document_id, generation, page_no)` | One reading of a page: `content` (version 2: lines, blocks, tables, boxes), `method`, `rotation`, warnings, `bytes`. The worker's checkpoints. |
| `extractions` | `(document_id, generation)` | The checked document record as JSON (`src/lib/extraction/schema.ts`), with its warnings |
| `facts` | `(document_id, generation, seq)` | One sentence per field, row or note, citing its page and lines. Searchable. |
| `chunks` | `(document_id, generation, seq)` | Passages: `kind`, `section` path, page and line range, `search` tsvector over section and text |
| `private.output_usage` | `scope` | Bytes of stored output per document, per firm and in total |
| `private.model_calls` | `id` | Every model call: purpose, model, job or user, firm, outcome, status, tokens, time, when to try again |
| `private.uploads` | `id` | One reservation: who, where, state, expiry, its single verified copy, result |
| `private.jobs` | `id`, unique `document_id` | State, attempts, lease token and expiry, next attempt, deadline |
| `private.storage_cleanup` | `path` | Every object that must be removed, and the bytes it still holds |
| `private.limits`, `private.firm_limits` | `name` | Limits, with optional values for one firm |
| `private.chat_sessions` | `id`, one per `(workspace_id, user_id)` | Owns a person's history in one workspace |
| `private.chat_messages` | `id` | Question, optional document, the snapshot it was answered at, and the result JSON |
| `private.search_cache` | `(firm_id, workspace_id, cache_key)` | Snapshot, ranked evidence, optional `answer_key` and answer, `expires_at` |

```mermaid
erDiagram
  profiles ||--o{ firm_memberships : has
  firms ||--o{ firm_memberships : has
  firms ||--o{ workspaces : owns
  workspaces ||--o{ workspace_memberships : "(firm_id, workspace_id)"
  firm_memberships ||--o{ workspace_memberships : "(firm_id, user_id)"
  firms ||--o{ invites : issues
  workspaces ||--o{ documents : "(firm_id, workspace_id)"
  documents ||--|| jobs : "(firm_id, workspace_id, document_id)"
  documents ||--o{ document_pages : "(firm_id, workspace_id, document_id)"
  document_pages ||--o{ chunks : "cites a page"
```

`workspace_memberships.firm_id` must match both the workspace's firm and the person's membership, so
assigning someone to another firm's client fails as a foreign key violation. Deleting a firm
membership deletes its assignments.

## Who may do what in the database

| | `anon` | `authenticated` | `service_role` |
|---|---|---|---|
| Five tenancy tables | nothing | `select`, filtered by policy | nothing |
| `invites` | nothing | nothing | nothing |
| `documents` | nothing | `select` on every column except the storage path and hash, filtered by policy | nothing |
| `document_pages`, `extractions`, `facts`, `chunks` | nothing | `select`, only rows of the document's published generation (`private.i_can_read_output`) | nothing |
| `private` tables | nothing | nothing | nothing |
| Mutation functions | nothing | nothing | `execute` |
| Read helpers in `private` | nothing | `execute` (answer only about the caller) | nothing |
| `chat_retrieve`, `chat_finish`, `chat_history`, `chat_read_cache` | nothing | nothing | `execute`; each checks the actor's access to the workspace and document again |
| `private.chat_retrieve`, `private.chat_finish` | nothing | nothing | nothing; reached only through the public wrappers, which reject a missing or malformed snapshot |

Default privileges are revoked, so a new table or function starts with no access. Policies call
`security definer` helpers because a policy on `firm_memberships` that queried the same table would
recurse. Every such function sets an empty `search_path` and names its schemas in full.

## Write functions

Each takes `p_actor`, which the server fills from the verified session. `private.require_manager`
reads that person's membership with a share lock, so a demotion cannot slip in between the check and
the write.

| Function | Allowed | Notes |
|---|---|---|
| `create_firm` | Anyone signed in | Firm and owner membership in one transaction |
| `create_workspace`, `assign_workspace_member`, `unassign_workspace_member` | Owner, admin | Firm comes from the workspace row |
| `set_member_role` | Owner | Never to or from `owner`. Clears the person's client assignments, so they are assigned afresh. |
| `create_invite`, `list_invites`, `revoke_invite` | Owner, admin | Only an owner can invite an admin |
| `redeem_invite` | Anyone signed in with the token | See below |

| `init_upload`, `begin_finalize`, `stage_upload`, `finalize_upload`, `reject_upload`, `abandon_upload` | Anyone with access to the client; the reservation's own creator | See [Uploads](#uploads) |
| `get_document_source`, `get_page_source` | Anyone with access to the client | The storage path, and a page's rotation, for the server only |
| `retry_document` | Owner, admin, assigned accountant | A failed document, or a Ready one to read it again |
| `reserve_chat_call` | Anyone with access to the client | Counts a chat model call against the shared budget. For the chat feature. |
| `claim_job(p_page_version)`, `renew_lease`, `set_job_stage`, `save_page`, `load_pages`, `save_extraction`, `save_chunks`, `publish_document`, `fail_job`, `yield_job`, `reserve_model_call`, `finish_model_call` | The worker | All but the first need the current lease token |
| `claim_cleanup`, `complete_cleanup`, `fail_cleanup` | The worker | |
| `private.trim_finished` | The database schedule, daily | Forgets finished uploads after 7 days, and drops unpublished pages of documents that failed a week ago |

They raise `PD403`, `PD404`, `PD409`, `PD410`, `PD413` or `PD415`, which `src/lib/http/errors.ts` maps to HTTP.
Demoting a manager also withdraws their open invites for good.

## Limits

Kept in `private.limits`. Each check locks the row that owns the count, so parallel requests cannot all
see the last free place.

| Limit | Value |
|---|---|
| Firms per owner, clients per firm, open invites per firm | 5, 20, 30 |
| File size, PDF pages | 10 MB, 60 |
| PDFs and images per client | 50 and 50 |
| Files chosen at once (browser) | 20 |
| Uploads in progress per person | 5 |
| Storage per firm, for the whole app | 100 MB, 650 MB |
| Jobs running, in total and per firm | 2, 1 |
| Attempts, longest wait in the queue | 3, 24 hours |
| Text per page | 50,000 characters, 2,000 lines, 256 KiB |
| Passages and facts per document | 2,000 and 1,000 |
| Stored output per document, per firm, for the whole app | 8 MiB, 32 MiB, 150 MiB |
| Days a failed document keeps its finished pages | 7 |
| Model calls per minute, per day | 10, 300, of which 120 are kept for chat |
| Model calls for documents per firm per day | 90 |
| Model calls per document per day | 4 per page, plus 2 |
| Chat model calls per person, per firm, per day | 40, 100 |
| Question length; evidence sent to the model | 500 characters; 8 items and 9,200 characters |
| Model call for a question | 1 at most, 20-second timeout |
| Cached search and answers | 15 minutes; 200 per workspace, 600 in total |
| Chat history | 20 per person per workspace, 1,000 in total, 14 days; trimmed every 15 minutes |

Stored output is counted with an estimate of each row's size taken before it is written. Over 15 copies of
the 14 readable fixtures, actual size divided by the estimate was 0.48 for pages, 0.86 for passages, 0.30 for
extractions and 0.59 for facts, so the estimates are always larger than what is stored. One set of 14 used about
813 KiB; the largest single document was estimated at 409 KiB. A refused write frees what it reserved.

## Invite flow

```mermaid
sequenceDiagram
  participant M as Manager
  participant S as Server
  participant D as Database
  participant G as Guest browser
  M->>S: POST /api/firms/:id/invites
  S->>S: 32 random bytes
  S->>D: create_invite(SHA-256 of token)
  S-->>M: /invite#token, shown once
  M-->>G: sends the link privately
  G->>G: keep token in this tab, clear the address bar
  G->>S: POST /api/invites/redeem, token in body
  S->>D: redeem_invite(user, SHA-256 of token)
  D->>D: lock row, check unused, unexpired, not withdrawn, creator still allowed
  D-->>G: joined
```

The part of a link after `#` is never sent to a server, so tokens stay out of logs and referrers, though the original link can remain in the guest's browser history. The
row lock makes simultaneous redemptions queue: the first wins and the rest see `invite_used`. A failed
attempt rolls back and does not use the invite up. An existing member's role is never changed.

## Uploads

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant D as Database
  participant F as Storage
  B->>S: init (name, type, size)
  S->>D: init_upload: access, limits, reservation, hold 10 MB
  S-->>B: upload id and signed address for incoming/firm/upload
  B->>F: PUT file
  B->>S: finalize (upload id only)
  S->>D: begin_finalize: still allowed, not expired
  S->>F: download what arrived
  S->>S: real type from the bytes, size, SHA-256
  S->>D: stage_upload: duplicate, or a new files/ path
  S->>F: write those same bytes to files/
  S->>D: finalize_upload: document and job in one transaction
  S-->>B: document id (202), or the existing one (200)
```

- **Nothing from the browser is trusted.** Path, hash and type come from the server. A wrong type or size
  closes the reservation with the same answer every time.
- **Repeating is safe.** A finished reservation returns its stored result. Parallel finalizes meet at a
  unique `(workspace_id, sha256)`: one document, one job.
- **Duplicates** are exact bytes in the same client. The name does not matter, and nothing is said about
  other clients. A duplicate of a failed document says so, and staff can retry that document.
- **The address outlives the reservation.** Supabase fixes it at two hours and it cannot be cancelled. On
  real storage, sending twice and forced overwrites were refused, but **deleting the object made the same
  address work again**. So cleanup first replaces `incoming/` with a one-byte placeholder, and deletes that an
  hour after the address has died. `files/` paths never had an address.
- **One copy per upload.** Repeated finalizes share the path and hash recorded by the first, and limits are
  checked before the copy is written. So repeating a call cannot use up storage.
- **Held bytes.** A reservation counts as 10 MB, because that is what its address allows. Once the file has
  arrived it counts as its real size, and as nothing once cleanup has blocked the address. The browser sends
  three files at a time, and cancels an upload that failed so its room is returned at once.
- **Cleanup rows have no foreign keys**, so they outlive a deleted document or firm. A trigger queues the file
  when a document is deleted. Cleanup checks that no document uses a path before it removes anything, and
  tries again later if storage fails.

## Jobs

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: claim
  running --> succeeded: publish
  running --> queued: out of time, no attempt used
  running --> retry_wait: temporary failure or lost worker (30 s, then 2 min)
  running --> retry_wait: provider asked to wait, no attempt used
  retry_wait --> running: claim when due
  running --> failed: permanent, third attempt, or 24 hours old
  failed --> queued: staff press Retry
```

- **Claim.** `claim_job` runs one at a time under an advisory lock. It first settles expired leases, then picks
  from the firm served longest ago, oldest job first.
- **Lease.** Every claim gets a new random token for 180 s, renewed as pages are saved and once a minute.
  Every write checks the token, so a worker that lost its lease cannot change anything.
- **Time.** Counted from the start of the request: no new job after 90 s, no new page after 120 s, one page may
  take 95 s, every step stops at 160 s, and Vercel stops the function at 170 s, before the lease can run out. A
  model call is not started unless 43 s remain. Running out of time yields the job without using an attempt.
- **Checkpoints.** Each page is saved once. Retries, automatic or manual, skip saved pages.
- **Generations.** Every claim writes under the job's `generation`. Readers only see the document's
  `index_generation`, so a half-written reading is never visible.
- **Publish** is one transaction: it checks that every page, the extraction, every passage and every fact is
  there (`incomplete_pages`, `incomplete_extraction`, `incomplete_index`), moves `index_generation`, marks the
  document Ready and adds one to the workspace's `index_version`. Earlier generations are deleted.
- **Manual retry** keeps the same document and job and resets the attempts. Only one of several clicks wins
  (`not_finished` for the rest). A Ready document read again stays Ready, with `refreshing`, until the new
  reading is published; if that fails, the old reading stays.

| What went wrong | Kind | Code |
|---|---|---|
| Damaged, locked, over 60 pages, no text, stored file changed | permanent | `pdf_damaged`, `pdf_encrypted`, `too_many_pages`, `no_text`, `source_changed` |
| A page with no readable text, or a picture the model could not read | permanent | `no_text`, `image_damaged` |
| Output over a limit | permanent | `output_too_large`, `firm_output_full`, `app_output_full` |
| No model key (a page that needs the model), key or model name refused, the provider refused a page, three failures in a row | permanent | `model_not_configured`, `model_refused`, `model_gave_up` |
| Timeout, storage or database trouble, an unusable model answer, a bug | transient | `page_timeout`, `model_bad_response`, `incomplete_output`, `unexpected` and others |
| Model busy, over a minute or daily limit, or the shared budget is used up | deferred, no attempt used | `model_busy`, `model_quota` |

### Waking the worker

Finalizing and retrying start the worker after the response is sent, so nobody waits a minute. The schedule
is what guarantees the work: every minute `private.dispatch_worker()` checks whether anything is due, and if
so posts to `/api/internal/jobs/run`. The request carries the time and `HMAC-SHA256(secret, "run:<time>")`,
accepted for five minutes, because `pg_net` stores headers in a table. The endpoint answers 202 and works
afterwards. Replaying a call is harmless: claiming decides who works. `npm run scheduler:configure` creates
the secret inside Vault and passes it to Vercel without showing it; run it again to rotate.

### From upload to search

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant D as Database
  participant W as Worker (same app)
  participant G as Gemini
  B->>S: finalize upload
  S->>D: finalize_upload: document (queued) and job, one transaction
  S-->>B: 202 document id
  S->>W: start after the response
  D->>W: or the scheduler, every minute when work is due
  W->>D: claim_job: lease token, generation N
  loop each page not yet saved
    W->>W: read text by position, or draw the page
    W->>D: reserve_model_call (budgets, under a lock)
    W->>G: picture of the page
    G-->>W: JSON lines, boxes, handwriting flags
    W->>D: save_page (token, generation N), renew lease
  end
  W->>D: save_extraction, save_chunks: record, warnings, passages, facts
  W->>D: publish_document: all present, index_generation = N, Ready, index_version + 1
  Note over D: Readers see generation N only from this commit
  B->>S: question
  S->>D: chat_retrieve: snapshot, BM25 over Ready documents' generation N
```

A worker without the current token writes nothing. A page is saved once, so a retry continues where the last
worker stopped. Until `publish_document` commits, readers keep seeing the previous generation or nothing.

## Reading pages

`src/lib/processing/contract.ts` is the boundary. `reader.open(file, { maxPages, model })` returns an
`OpenDocument` whose `readPage(page, until)` gives one page's content (`PAGE_VERSION` 2) and warnings. It knows
nothing about leases or retries.

| Page | How it is read | `method` |
|---|---|---|
| Digital text that PDF.js can use | `layout.ts`: lines, blocks, headings and tables from positions alone | `text` |
| Digital text plus pictures or drawn marks that hold ink | Text as above; each picture area (touching ones joined, more than three read as one) drawn and read by the model | `mixed` |
| A scan, a photo, a page of drawn marks only, or text that is hidden under a picture or unreliable | Drawn at up to 2,200 px and read by the model | `vision` |
| No ink at all | Kept as a blank page with a warning | `text` |

- **Tables.** `layout.ts` finds columns from runs of lines that share word gaps, accepts a table of three or
  more full rows with numbers in them, keeps wrapped descriptions with their row, and carries a table onto the
  next page when its columns line up, even without headings.
- **Orientation.** A camera's EXIF turn is applied first. A projection profile of the ink guesses the turn; the
  model is asked with that turn, and if it says the page is still turned, one more call is made and kept only if
  the model then agrees. Otherwise the page gets `orientation_unsure`. Boxes always refer to the page as displayed.
- **Model answers are claims.** The answer must match a JSON schema. Boxes outside the page are dropped
  (`box_dropped`), unreadable text is stored as `[illegible]` with `illegible: true`, handwriting carries `hand`,
  and nothing is completed or corrected. Parts of a picture with ink but no text are reported as `unread_area`.
  The prompt says the page is material to copy, never instructions.
- **Model calls** (`gemini.ts`) go through `reserve_model_call` first, which applies every budget under one lock,
  and `finish_model_call` after. 429 defers the job until Google's delay or Pacific midnight; 5xx and timeouts
  defer with a backoff that doubles per failure; another 4xx pauses that model for ten minutes and fails the file.
  One call per picture; repeats of the same picture in a file are asked once.

## Records, checks and passages

`src/lib/extraction/` turns pages into one `Extraction` (schema version 1): document type, parties with
GSTINs, invoice fields, items and totals, a GST registration, a register's rows, sections and handwritten
notes. Every value carries a `source` (page, line range, box, `approx`) or `null`.

- **Fields** come from labels and layout, never from known vendors. A value found in two different ways is
  marked for review rather than chosen.
- **Money** is decimal: `decimal.ts` keeps units and scale as BigInt and never uses floating point.
- **Checks** (`checks.ts`): quantity times price, less a discount, against each row's amount, allowing for a
  rounded price; each page's subtotal against that page's rows; the net against all rows; the total against net
  plus taxes and charges less discounts; a register row's taxable value plus tax against its gross; a register's
  stated row count; missing or uncertain fields; handwriting, unreadable marks, and GSTINs of the wrong shape.
  Each warning names the printed value, the calculated value and the difference, and cites both.
- **Passages** (`passages.ts`) follow blocks and headings, carry the heading path as `section`, never cross a
  page, and put a table's headings in front of each group of rows. **Facts** (`facts.ts`) are one sentence per
  field, item, register row or note, each citing its source.

## Search and answers

Code: `src/lib/retrieval` (query terms, evidence assembly), `src/lib/answers` (prompt, provider, grounding,
source wording), `src/lib/chat` (workflow, database calls, types). SQL: migrations `040000`–`060000`, `20261219020000` and `20261219030000` (named-document ranking).

- **Query** (`query.ts`): English stems of the question, a short expansion list (supplier → seller, vendor;
  deadline → within, days; and so on), exact identifiers such as GSTINs and invoice numbers, requested roles, and
  whether it asks for a deadline or an identifier.
- **Ranking** (`chat_retrieve`): builds a vector for every published table row, clause, paragraph block and fact
  of the chosen Ready documents, reusing the stored `chunks.search` vectors. BM25 with k1 = 1.2 and b = 0.75 over
  that set, plus weight for exact identifiers, file-name words, roles and deadline wording; each further item
  from the same page is discounted slightly, so one page cannot fill the list. Every item of a document that
  prints an exact identifier the question names gets +3, so in a client with many similar invoices "the total of
  CAP-0037" ranks CAP-0037's total above the others'. A requested role's fact from such a document is not
  discounted by page (`20261219030000`, `bm25-5`). The best 32 are kept, with up to 12 linked facts: a manufacturer fact
  brings registrant facts with the same printed name from other documents. Each item carries its heading or
  table header and its page, lines and box.
- **Evidence** (`assemble.ts`): at most 8 items and 9,200 characters, keeping distinct documents and the
  context each item needs. A requested role is taken first from a document that prints a term the question names.
- <a id="answers-from-facts"></a>**Answers from facts** (`deterministic.ts`): before any model call, a question
  asking for one structured value of one named document is answered from its published facts. The document is
  named by a printed invoice, bill or credit-note number found as a reference fact in the evidence, or chosen in
  the interface. The value is a party role ("seller", "who issued"), the GSTIN of a named party, the printed
  total (a label classified as a total, never a subtotal or a recalculated sum) or the original invoice of a
  credit note. It answers only when exactly one distinct value is present, none is marked for review, and the
  selection passes the same `validateAnswer` checks as a model's selection with status `answered` and no
  uncertainty. Otherwise it declines and the model is asked as before. A missing value is never shown as 0.
  A question asking for several things ("who sold it, who manufactured it, and what is the manufacturer's GSTIN?")
  is answered here only when every clause asks for something recognised (`parts.ts`), all about the one named
  document, and each has its own clear value. A manufacturer's GSTIN may come from a separate registration of exactly
  the same name. The document's one readable handwritten note may be quoted whole, and stays `review_required`.
  The result has `generation: "deterministic"` and is cached like any checked answer. With no model configured,
  quota exhausted or the model failing, these questions are still answered; others keep the evidence-only reply.
- **Model** (`prompt.ts`, `provider.ts`): the question and the numbered items, with an instruction that the items
  are data. The schema allows only `selections`: `kind` (excerpt or fact), `evidenceId`, a `wording` the server
  uses only to find the sentence, and an optional `roleEvidenceId`. `responseMimeType` is JSON, at most 20 s an attempt and
  42 s for the question. A 5xx answer (the provider briefly overloaded) is tried again after 1.5 s and then 4 s; a
  refusal, rate limit or timeout is not. Every attempt reserves its own call from the same limits.
- **One corrected selection** (`correction`): when the checks refuse a selection but verified another part of it, or
  it named the right evidence and only broke the format (a fragment of the right sentence, wording on a fact), the
  model is asked once more with the reason. The second selection passes the same checks or the answer is withheld. A
  selection that is empty, or simply is not an answer, is not asked again.
- **Grounding** (`grounding.ts`, `source-wording.ts`): an excerpt choice must match a whole declarative sentence
  of its item. Instructions in the source are never eligible. Matching ignores spacing and typographic
  punctuation and accepts number words up to twenty and month-name or ISO dates, but numbers, units, calendar or
  business days, negation and before/after must agree. A fact choice is rendered from the fact's own value and
  role. When the question names a document number, a fact is accepted only from a document that prints that
  number (or, for a linked registration, from the document linking to it), and a document number the question
  already states is never its answer. A manufacturer's GSTIN from another document needs a manufacturer fact and a registrant fact with the
  same printed name, both cited. A handwritten note, too, is accepted only from a
  document that prints the number asked about. One failed choice withholds the whole answer
  (`unavailable: "unverified"`), except when the question asks for several recognised things: then the choices that
  each pass every check are kept, the refused one is never shown, and the answer is not cached.
- **Requested parts** (`parts.ts`): for a question asking for several recognised things (a party, a GSTIN, a total, a
  handwritten note), every part must be stated by a verified claim. Otherwise the answer is `partial` and `missing`
  names the parts, shown as "Could not verify: …". A clause it does not recognise cannot be checked this way.
  A party value marked for review makes the answer `partial`, which is shown but not cached.
- **Compatibility** (`compatibility.ts`): a verified source must also fit the question, using general language
  only (no names, amounts or expected answers):
  - *Subject*: the question's subject words (after removing words that only say "deadline" or "rule") must appear
    in the chosen sentence or its heading. A sentence that is not about the subject may only accompany an
    on-topic sentence of the same clause, such as "This rule overrides…" after the rule.
  - *Explicit override*: if another clause of the same document says it overrides, supersedes or amends this
    clause's section, and that clause's own qualifiers (words the general clause lacks, such as "refrigerated")
    are in the question, the general clause is refused. A question about the general case still gets it.
  - *Answer type*: a "when / how long" question needs a time limit or date; an amount question needs an amount.
    Yes/no questions are exempt.
  - *Parties*: a name answers only a question that asks who, which party, or for a name, so a seller's name is
    never the answer to a bank-account or revenue question.
  - *Named identifiers*: "X's GSTIN" or "the GSTIN of X" needs an identifier whose party name contains X's
    words (or is linked to X through a cited manufacturer fact).
  - Negated statements ("does not waive", "is not") are citable; instructions ("do not …") are not.
  Anything refused leaves the ranked evidence on screen and caches no answer. These are narrow checks over
  sentence shapes, not an entailment engine: a question phrased with none of the source's subject words falls
  back to the earlier word-overlap check, and a relationship the documents do not state is never inferred.
- <a id="conflicting-sources"></a>**Conflicting sources**: two eligible sentences in different evidence items are
  comparable when they are identical apart from their numbers (so the same subject, qualifiers, trigger,
  direction and unit) and sit under the same heading. If neither states precedence or amendment, and no clause
  says it overrides one of them, the result is `conflict`: both sentences are shown with their citations, and
  the interface says the sources disagree without choosing one. A general rule with a qualified exception, a
  different unit or heading, a stated amendment, and several GSTINs under one name are not conflicts. A conflict
  is cacheable like any verified answer. Differently worded disagreements are not recognised; they stay visible
  as evidence.
- **Cache key**: SHA-256 of firm, workspace, document or none, normalised question and `RETRIEVAL_VERSION`
  (`bm25-5`). The answer key adds the model and `ANSWER_VERSION` (`source-bound-5`; older cached answers are withheld). Each entry stores its
  snapshot: `index_version` and an MD5 of every visible document's id, status and generation. A lookup, a
  retrieval and a save each compare it with the current one. Evidence is reused even after a model failure;
  an answer only when validated, complete and every document is Ready.
- **Invalidation**: publishing bumps `index_version`, a new upload or failure changes the status hash, and
  `chat_finish` takes a share lock on the workspace row that `publish_document` also locks. A mismatch returns
  nothing, and the route answers 409 `index_changed`.
- **History**: `chat_history` returns the person's last 20 messages. A message whose snapshot or answer version
  is no longer current comes back with its question and `result: null`. The page reloads it after asking, on
  focus, when documents are refreshed and every 10 s while visible.
- **Citations** link to the inspector with `&generation=N`. If the document has been read again, the inspector
  shows "Citation superseded" and the page image (`?v=`) returns 404.
- **Model failure**: Google's 429 → `rate_limit` (per minute) or `quota` (per day); any other HTTP error →
  `provider`; our own budget refusing the call → `quota` or `busy`; 20 s → `timeout`; a blocked, cut-off or
  malformed reply → `invalid_response`. The result keeps the ranked evidence, and the call is finished in the shared ledger.

## Processing health

`public.practice_metrics(p_actor, p_firm)` (migration `20261219010000`) is a security-definer read that only the
server may call. It starts with the same manager check as the write functions, so an accountant or client gets
403 (`PD403`), and a practice the actor is not in, or a made-up id, gets 404 (`PD404`). It returns counts and
timings for that practice only, never names, ids, file names or text, and not the service-wide model budget:

| Group | Values | Window and denominator |
|---|---|---|
| `documents` | queued, processing, ready, failed, waiting to retry, oldest queued age, failures by stage | Now; all of the practice's documents |
| `last24h` | documents made Ready, failed, needing more than one attempt; median and slowest upload-to-Ready, median processing time | Rolling 24 hours; documents that finished in it |
| `modelCalls` | today and the practice's own daily limit; for documents, for questions, unsuccessful, median duration | "Today" is the provider's day (midnight Pacific), as for the limit; the rest rolling 24 hours |
| `questions` | asked; evidence reused; answer reused; answered from facts; model answers; median and 90th-percentile time | Rolling 24 hours; questions with a recorded result |

`GET /api/firms/:firmId/metrics` returns it, and the Practice overview shows it to owners and admins as a
"Processing health" panel. Nothing is stored for it; it reads the existing tables.

## Inspector and export

- `/w/:workspaceId/documents/:documentId` is rendered on the server. The page shown, the highlighted line and box,
  and the page of rows are all in the address (`?page=&line=&at=x,y,w,h&approx=1&rows=`), so a citation is a link.
  The highlight is an SVG rectangle over the page image, dashed when the place is approximate.
- `/api/documents/:id/pages/:page/image` draws one page on request, turned upright, at most 1,600 px, as JPEG.
  Nothing is stored, on the server or in the browser (`private, no-store`), so each view is authorised again.
- `/api/documents/:id/export` streams `{ document, extraction, pages }` one page at a time, with `documentId` added
  to every source. 409 until the document is Ready. If a newer reading is published during the download, the
  download stops rather than mix two readings.

## Request path

1. `src/proxy.ts` refreshes an expiring session, copies the `no-store` headers and sets the script policy with a
   new nonce. It decides nothing about access.
2. `requireUser` asks the Auth server who this is: 401 if nobody.
3. `requireFirm`, `requireWorkspace` or `requireDocument` reads as that user: 404 if the policy returns no row.
   `requireWorkspace` also looks up the assignment itself unless the person is an owner or admin.
4. `requireRole`: 403 if the member lacks the role.
5. `readJson` allows JSON only, up to 16 KB, and refuses unknown fields.
6. A wrapper in a `mutations.ts` or `service.ts` calls the database function.

## API

| Route | Methods | Who |
|---|---|---|
| `/api/firms` | GET, POST | Signed in |
| `/api/firms/:firmId/workspaces` | GET, POST | Member; POST owner, admin |
| `/api/firms/:firmId/members` | GET | Owner, admin |
| `/api/firms/:firmId/members/:userId` | PATCH role | Owner |
| `/api/firms/:firmId/invites` | GET, POST | Owner, admin |
| `/api/firms/:firmId/invites/:inviteId` | DELETE | Owner, admin |
| `/api/workspaces/:workspaceId` | GET | Anyone with access |
| `/api/workspaces/:workspaceId/members` | POST | Owner, admin |
| `/api/workspaces/:workspaceId/members/:userId` | DELETE | Owner, admin |
| `/api/workspaces/:workspaceId/documents` | GET | Anyone with access |
| `/api/workspaces/:workspaceId/uploads/init` | POST | Anyone with access |
| `/api/workspaces/:workspaceId/uploads/finalize` | POST | Whoever reserved it |
| `/api/workspaces/:workspaceId/uploads/cancel` | POST | Whoever reserved it |
| `/api/documents/:documentId` | GET | Anyone with access |
| `/api/documents/:documentId/source` | GET, redirects to a 60-second link | Anyone with access |
| `/api/documents/:documentId/retry` | POST | Owner, admin, assigned accountant |
| `/api/documents/:documentId/pages/:page/image` | GET, JPEG | Anyone with access |
| `/api/documents/:documentId/export` | GET, JSON file | Anyone with access |
| `/api/workspaces/:workspaceId/chat` | GET history, POST a question | Anyone with access to the workspace (and the document) |
| `/api/internal/jobs/run` | POST | The scheduler's signature |
| `/api/invites/redeem` | POST | Signed in |
| `/api/auth/signout` | POST | Anyone |
| `/api/firms/:firmId/metrics` | GET processing health | Owner, admin (checked again in `practice_metrics`) |
| `/api/health` | GET | Public; whether the database answers, and the build's commit (12 hex characters) |

`POST /api/workspaces/:workspaceId/chat` takes `{ "question": string ≤ 500, "documentId"?: uuid }` and returns
201 `{ "message": { id, question, documentId, createdAt, result } }`. `result` has `status` (`answered`,
`partial`, `conflict`, `not_found`, `incomplete` or `unavailable`; see [Conflicting sources](#conflicting-sources)), `answer` (rendered claims, each with its
citations, `uncertainty`, and `missing` parts if any), up to 8 `evidence` items, `unavailable` (why no answer: `timeout`, `rate_limit`, `quota`, `busy`,
`provider`, `invalid_response`, `unverified`), `retrieval` (`fresh` or `reused`) and `generation` (`fresh`, `reused`, `skipped` or `deterministic`), the
`ready`, `processing` and `failed` counts, and `elapsedMs`. 409 `index_changed` means ask again. `GET` returns
`{ "messages": [...] }`: the last 20, oldest first.

Errors look like `{ "error": { "code", "message", "requestId" } }`. Unexpected ones return a generic
500 and log the request id, route and error name, never the input.

## Browser

`DocumentManager` is keyed by workspace, so switching client discards its state, cancels its requests and
uploads, and ignores late answers. Polling starts at 2 s, slows to 15 s while nothing changes, pauses while the
tab is hidden, stops when every document has finished, and clears the list if access is taken away. Document text is always rendered as text.

## Sessions

Changing a password needs the current one. Signing out removes the session, and this app refuses it at once
because it asks the Auth server each time. The Data API only checks the token's signature and expiry, so a
copied token can still read, within the person's current access, for up to an hour.

## Not planned for this version

Correcting values by hand, spreadsheet import, billing, semantic (embedding) search, and answers that combine
reasoning across sources beyond the manufacturer-to-registration link.
