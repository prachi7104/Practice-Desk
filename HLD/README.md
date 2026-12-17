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
  B -->|one-time signed upload| S[Private file storage]
  N -->|verify, copy, 60-second links| S
  C[Database scheduler] -->|every minute when work is due, signed| N
  N -->|pictures of scanned pages, server key| G[Gemini, free tier]
```

One app and one database project. A person's browser holds only a public key, so the database must
be safe even if that key is used directly. That single fact drives most of this design.

## Components

| Component | Job | State |
|---|---|---|
| Next.js app | Pages, API, access checks | Built |
| Supabase Auth | Passwords, sessions, refresh | Built |
| Postgres | Tenancy data, read policies, write functions | Built |
| Private storage bucket | Original documents. PDF, PNG and JPEG up to 10 MB. No user access. | Built |
| Upload service | Checks what arrived, removes duplicates, keeps a copy nobody can overwrite | Built |
| Job queue and runner | Short resumable runs, started by an upload and by the database scheduler | Built |
| Page reader | Digital PDF text and tables by position; scans, photos, pictures and handwriting by Gemini; orientation | Built |
| Extraction and checks | Typed records (invoice, credit note, GST registration, register, notice, agreement), decimal reconciliation, warnings, every value cited | Built |
| Model budget | Every model call is counted in the database before it is made: per minute, per day, per firm, per document, with a share kept for chat | Built |
| Inspector and export | Page image with highlighted source, fields, rows, warnings, transcription; JSON download | Built |
| Search and answers | Find evidence, answer with citations, cache answers | Being built separately; see the [handoff](../docs/handoffs/retrieval-contract.md) |

## From file to Ready

1. The server reserves an upload and returns a signed address. The browser sends the file straight to storage.
2. The server downloads what arrived, checks its real type, size and SHA-256, and writes **its own copy** to a
   path no browser ever had an address for. Only that copy is used from then on.
3. The same bytes in the same client workspace return the existing document. Otherwise one transaction
   creates the document and its job, and the person gets an id straight away.
4. A worker takes the job and reads each page: digital text by its positions, pictures by Gemini. It saves each
   page as it goes, builds one checked record for the document, its warnings, passages and facts, and publishes
   them at once. Until then nobody can read any of it.
5. If a worker stops, the next one continues after the last saved page. If the model is busy or its quota is
   used up, the job waits without using an attempt.
6. Reading a Ready document again keeps the old reading visible until the new one is published.

## Tenancy and trust boundaries

A **firm** has members and **workspaces**, one per client. Owners and admins reach every workspace in
their firm. Accountants and client users reach only the ones they are assigned to.

| Boundary | Protection |
|---|---|
| Browser to database | Read-only grants, filtered by row-level security. No write permission exists. |
| Browser to app | Session verified with the Auth server on each request; same-origin check on writes |
| App to database | The server key can only run named functions. It has no direct table access. |
| Browser to storage | One signed address per upload, for a path that is never used as a document. No read access. |
| Scheduler to app | Each call carries a signature of the time, valid for five minutes. The secret stays in Vault and Vercel. |
| Page to script | Only scripts carrying that response's one-time nonce can run |
| Firm to firm | Composite foreign keys: a cross-firm link cannot be stored, whoever writes it |
| Between requests | Every user-specific response is rendered per request and marked `no-store` |

Between firms, three layers must all fail before data crosses: the route guard, the database policy or
function, and the schema constraint. Between two clients of one firm there are two: the guard checks the
person's assignment itself, and so does the policy. Tests break the policy on purpose to prove the guard holds.

## Main decisions

| Decision | Why | Cost |
|---|---|---|
| Writes only through database functions | Check and change happen in one transaction; users cannot tamper through the public API | Logic is split between TypeScript and SQL |
| Invites are secret links, not matched by email | Emails are unverified here, so an address proves nothing | Whoever opens a leaked link first gets that access, until it is used, withdrawn or expires |
| 404 for anything out of reach | Does not reveal that another client exists | Less specific errors for people with a stale link |
| No shared page cache | Cannot leak between tenants | Each page view queries the database |
| Queue in Postgres, worker in the same app | Job state and documents change in one transaction; nothing else to run | Work must fit in short resumable runs |
| At most two jobs at once, one per firm | Keeps a free plan responsive and stops one firm taking every turn | A large batch takes longer |
| Copy each upload before using it | The signed address stays valid for two hours and cannot be cancelled | One extra write per file |
| Read pictures with a model, but check its answer | Scans and handwriting need it; a model can misread or invent | Each value is cited and approximate; unreadable marks are kept as unreadable |
| Totals are recalculated, never trusted | An accountant needs to see where a document disagrees with itself | Warnings on documents that round or present totals unusually |
| One free model, no paid fallback | Free plans only; one behaviour to explain | A busy day can delay scans until the quota resets |
| Count model calls in the database before calling | Parallel workers cannot overspend the free quota | One extra database call per model call |

## Scale

Planning assumptions: 1,000 firms, 5,000 accountants with 2,000 active a day, 20,000 documents and
40,000 questions a day. The free plans used here are for a demonstration, not for that load.

- **Built for it:** access checks are indexed lookups by firm and user, and the app holds no state,
  so it scales by adding instances.
- **Breaks first:** the two-job limit, then Auth server calls (one or more per request) and the database
  connection limit.
- **Next step at that size:** verify sessions locally from signed tokens, paid database compute, then
  separate workers for documents.

## Known limits

- Unverified emails, no ownership transfer, no member or document removal, and no audit log.
- Requests are rate limited only on Supabase's sign-in and sign-up endpoints. Stored things are capped by the
  [limits](../LLD/README.md#limits).
- Signing out ends the session in this app at once. A copied access token still works against the read-only
  Data API until it expires, up to an hour later. Losing a role or assignment applies to it immediately.
- Filled-in form fields are not read. Those pages fail and say why.
- Model readings of handwriting vary between calls. They are flagged for review, never trusted silently.
- Boxes from the model are approximate, and passages do not carry boxes yet, only page and line range.
- PDF.js runs inside the request's process, so a hostile PDF can stop that one function. The lease returns the
  job to the queue and it fails after three attempts. A separate worker process would contain it better.
- Sign-up is open, so someone with many accounts could reserve much of the app's 650 MB for a while.
