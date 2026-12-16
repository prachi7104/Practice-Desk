# Low-level design

Covers what is implemented in Phase 1. Planned tables and flows are listed at the end.

## Tables

| Table | Key | Notes |
|---|---|---|
| `profiles` | `id` = auth user | Filled by a trigger. The display name is user-supplied and grants nothing. |
| `firms` | `id` | |
| `firm_memberships` | `(firm_id, user_id)` | `role`; a partial unique index allows one owner per firm |
| `workspaces` | `id`, unique `(firm_id, id)` | Name unique per firm, ignoring case; `index_version` is reserved for answer caching |
| `workspace_memberships` | `(workspace_id, user_id)` | Two composite foreign keys share `firm_id` |
| `invites` | `id` | SHA-256 of the token, role, optional workspace, expiry, used and revoked times |

```mermaid
erDiagram
  profiles ||--o{ firm_memberships : has
  firms ||--o{ firm_memberships : has
  firms ||--o{ workspaces : owns
  workspaces ||--o{ workspace_memberships : "(firm_id, workspace_id)"
  firm_memberships ||--o{ workspace_memberships : "(firm_id, user_id)"
  firms ||--o{ invites : issues
```

`workspace_memberships.firm_id` must match both the workspace's firm and the person's membership, so
assigning someone to another firm's client fails as a foreign key violation. Deleting a firm
membership deletes its assignments.

## Who may do what in the database

| | `anon` | `authenticated` | `service_role` |
|---|---|---|---|
| Five tenancy tables | nothing | `select`, filtered by policy | nothing |
| `invites` | nothing | nothing | nothing |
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

They raise `PD403`, `PD404`, `PD409` or `PD410`, which `src/lib/http/errors.ts` maps to HTTP.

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

## Request path

1. `src/proxy.ts` refreshes an expiring session and copies the `no-store` headers. It decides nothing.
2. `requireUser` asks the Auth server who this is: 401 if nobody.
3. `requireFirm` or `requireWorkspace` reads as that user: 404 if the policy returns no row.
4. `requireRole`: 403 if the member lacks the role.
5. `readJson` allows JSON only, up to 16 KB, and refuses unknown fields.
6. A wrapper in `src/lib/tenancy/mutations.ts` calls the database function.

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
| `/api/invites/redeem` | POST | Signed in |
| `/api/auth/signout` | POST | Anyone |
| `/api/health` | GET | Public; reports only whether the database answers |

Errors look like `{ "error": { "code", "message", "requestId" } }`. Unexpected ones return a generic
500 and log the request id, route and error name, never the input.

## Planned, not implemented

Tables `documents`, `uploads`, `jobs`, `document_pages`, `extracted_records`, `chunks`, `search_cache`,
`messages` and `model_usage`; signed uploads and downloads; the job runner; extraction; search;
answers. See sections 7 to 11 of the approved design.
