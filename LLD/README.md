# Low-level design

Covers what is implemented. Planned tables and flows are listed at the end.

## Tables

| Table | Key | Notes |
|---|---|---|
| `profiles` | `id` = auth user | Filled by a trigger. The display name is user-supplied and grants nothing. |
| `firms` | `id` | |
| `firm_memberships` | `(firm_id, user_id)` | `role`; a partial unique index allows one owner per firm |
| `workspaces` | `id`, unique `(firm_id, id)` | Name unique per firm, ignoring case; `index_version` is reserved for answer caching |
| `workspace_memberships` | `(workspace_id, user_id)` | Two composite foreign keys share `firm_id` |
| `invites` | `id` | SHA-256 of the token, role, optional workspace, expiry, used and revoked times |
| `documents` | `id`, unique `(workspace_id, sha256)` | Status, stage, failure, page progress, and the published `generation` |
| `document_pages` | `(document_id, page_no)` | Lines with boxes as JSON, plus warnings. The worker's checkpoints. |
| `chunks` | `(document_id, generation, seq)` | Passages with page and line range, and a `tsvector` |
| `private.uploads` | `id` | One reservation: who, where, state, expiry, its single verified copy, result |
| `private.jobs` | `id`, unique `document_id` | State, attempts, lease token and expiry, next attempt, deadline |
| `private.storage_cleanup` | `path` | Every object that must be removed, and the bytes it still holds |
| `private.limits`, `private.firm_limits` | `name` | Limits, with optional values for one firm |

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
| `document_pages`, `chunks` | nothing | `select`, only for Ready documents; passages only of the published generation | nothing |
| `private` tables | nothing | nothing | nothing |
| Mutation functions | nothing | nothing | `execute` |
| Read helpers in `private` | nothing | `execute` (answer only about the caller) | nothing |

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
| `get_document_source` | Anyone with access to the client | Returns the storage path to the server |
| `retry_document` | Owner, admin, assigned accountant | Failed documents only |
| `claim_job`, `renew_lease`, `set_job_stage`, `save_page`, `load_pages`, `save_chunks`, `publish_document`, `fail_job`, `yield_job` | The worker | All but the first need the current lease token |
| `claim_cleanup`, `complete_cleanup`, `fail_cleanup` | The worker | |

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
- **Time.** Counted from the start of the request: no new job after 90 s, no new page after 120 s, and Vercel
  stops the function at 170 s, before the lease can run out.
- **Checkpoints.** Each page is saved once. Retries, automatic or manual, skip saved pages.
- **Publish** is one transaction: it checks that every page and passage is there, marks the document Ready and
  adds one to the workspace's `index_version`. Policies hide pages and passages until then.
- **Manual retry** keeps the same document and job and resets the attempts. Only one of several clicks wins.

| What went wrong | Kind | Code |
|---|---|---|
| Damaged, locked, over 60 pages, no text, stored file changed | permanent | `pdf_damaged`, `pdf_encrypted`, `too_many_pages`, `no_text`, `source_changed` |
| A page that is a scan, or whose pictures cover a quarter of it | permanent for now | `vision_not_available` |
| Filled-in form fields, notes, or a font with no usable characters | permanent for now | `unread_content` |
| Timeout, storage or database trouble, a bug | transient | `page_timeout`, `unexpected` and others |
| A provider asks for time | deferred | Not produced yet |

### Waking the worker

Finalizing and retrying start the worker after the response is sent, so nobody waits a minute. The schedule
is what guarantees the work: every minute `private.dispatch_worker()` checks whether anything is due, and if
so posts to `/api/internal/jobs/run`. The request carries the time and `HMAC-SHA256(secret, "run:<time>")`,
accepted for five minutes, because `pg_net` stores headers in a table. The endpoint answers 202 and works
afterwards. Replaying a call is harmless: claiming decides who works. `npm run scheduler:configure` creates
the secret inside Vault and passes it to Vercel without showing it; run it again to rotate.

## Reading and passages

`src/lib/processing/contract.ts` is the boundary: an `Extractor` opens a file and reads one page, an
`Indexer` turns pages into passages, and neither knows about leases or retries.

- `pdf-text` uses PDF.js. It groups text into lines, keeps wide gaps as tabs, and stores boxes as fractions of
  the upright page. A blank page, a small unread picture or a digital signature leaves a warning. Anything else
  it can see but not read makes the page fail, and PDF.js is told to stop at errors instead of skipping them.
  It cannot notice a font that maps its letters to the wrong, but ordinary, characters.
- `passages` joins whole lines up to a size, never across a page, so a passage always cites one page and a line range.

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
| `/api/documents/:documentId` | GET; pages only when Ready | Anyone with access |
| `/api/documents/:documentId/source` | GET, redirects to a 60-second link | Anyone with access |
| `/api/documents/:documentId/retry` | POST | Owner, admin, assigned accountant |
| `/api/internal/jobs/run` | POST | The scheduler's signature |
| `/api/invites/redeem` | POST | Signed in |
| `/api/auth/signout` | POST | Anyone |
| `/api/health` | GET | Public; reports only whether the database answers |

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

## Planned, not implemented

Tables `extracted_records`, `search_cache`, `messages` and `model_usage`; reading scans and photos; invoice
and clause records; ranked search; answers. See sections 9 to 11 of the approved design.
