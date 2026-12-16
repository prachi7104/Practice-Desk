# High-level design

**Built** marks what exists today. **Planned** marks approved design that is not implemented yet.
The reasoning behind each choice is in the [approved design](../docs/plans/2026-12-16-practice-desk-design.md).

## System

```mermaid
flowchart LR
  B[Browser] -->|sign up, sign in| A[Supabase Auth]
  B -->|pages and JSON, session cookie| N[Next.js on Vercel, Mumbai]
  N -->|reads, as the signed-in user| P[(Postgres with row-level security)]
  N -->|writes, server key, functions only| P
  B -. signed upload, planned .-> S[Private file storage]
  N -. signed links, planned .-> S
  C[Database scheduler] -. every minute when work is due, planned .-> N
  N -. scans and answers, planned .-> G[Gemini]
```

One app and one database project. A person's browser holds only a public key, so the database must
be safe even if that key is used directly. That single fact drives most of this design.

## Components

| Component | Job | State |
|---|---|---|
| Next.js app | Pages, API, access checks | Built |
| Supabase Auth | Passwords, sessions, refresh | Built |
| Postgres | Tenancy data, read policies, write functions | Built |
| Private storage bucket | Original documents. PDF, PNG and JPEG up to 10 MB. No user access. | Bucket built, uploads planned |
| Job runner | Short resumable runs started by the database scheduler | Planned (scheduler path smoke-tested) |
| Extraction, search, answers | Read documents, find evidence, answer with citations | Planned |

## Tenancy and trust boundaries

A **firm** has members and **workspaces**, one per client. Owners and admins reach every workspace in
their firm. Accountants and client users reach only the ones they are assigned to.

| Boundary | Protection |
|---|---|
| Browser to database | Read-only grants, filtered by row-level security. No write permission exists. |
| Browser to app | Session verified with the Auth server on each request; same-origin check on writes |
| App to database | The server key can only run named functions. It has no direct table access. |
| Firm to firm | Composite foreign keys: a cross-firm link cannot be stored, whoever writes it |
| Between requests | Every user-specific response is rendered per request and marked `no-store` |

Three independent layers (route guard, database policy or function, schema constraint) must all fail
before one client's data could reach another.

## Main decisions

| Decision | Why | Cost |
|---|---|---|
| Writes only through database functions | Check and change happen in one transaction; users cannot tamper through the public API | Logic is split between TypeScript and SQL |
| Invites are secret links, not matched by email | Emails are unverified here, so an address proves nothing | Whoever opens a leaked link first gets that access, until it is used, withdrawn or expires |
| 404 for anything out of reach | Does not reveal that another client exists | Less specific errors for people with a stale link |
| No shared page cache | Cannot leak between tenants | Each page view queries the database |

## Scale

Planning assumptions: 1,000 firms, 5,000 accountants with 2,000 active a day, 20,000 documents and
40,000 questions a day. The free plans used here are for a demonstration, not for that load.

- **Built for it:** access checks are indexed lookups by firm and user, and the app holds no state,
  so it scales by adding instances.
- **Breaks first:** Auth server calls (one or more per request) and the database connection limit.
- **Next step at that size:** verify sessions locally from signed tokens, paid database compute, then
  separate workers for documents.

## Known limits

Unverified emails, no ownership transfer, no member removal, no audit log, and rate limiting only on
Supabase's sign-in and sign-up endpoints.
