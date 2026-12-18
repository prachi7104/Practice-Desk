# High-level design

**Built** marks what exists today. **Planned** marks approved design that is not implemented yet.
The reasoning behind each choice is in the [approved design](../docs/plans/2026-12-16-practice-desk-design.md).

## System

```mermaid
flowchart LR
  B[Browser] -->|sign up, sign in| A[Supabase Auth]
  B -->|pages and JSON, session cookie| N[Next.js on Vercel, Mumbai]
  subgraph P[Postgres with row-level security]
    subgraph F[Firm boundary: every row carries firm_id]
      subgraph W[Client workspace boundary: documents, readings, answers]
        R[Pages, passages and facts of a new reading, hidden] -->|publish_document, one transaction| I[Published generation: searchable, index_version + 1]
      end
    end
  end
  N -->|reads as the signed-in user: own firm, assigned workspaces only| I
  N -->|worker writes with a lease token, server key, functions only| R
  B -->|one-time signed upload| S[Private file storage]
  N -->|verify, copy, 60-second links| S
  C[Database scheduler] -->|every minute when work is due, signed| N
  N -->|pictures of scanned pages, server key| G[Gemini, free tier]
  N -->|a question and at most 8 numbered passages from one workspace| G
```

Search reads only the published generation of Ready documents in one workspace. A reading becomes searchable
in the same transaction that publishes it, and that transaction moves the workspace's `index_version`, which
retires cached answers.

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
| Search | BM25 in Postgres over the published passages, table rows, clauses and facts of the chosen Ready documents | Built (Codex) |
| Answers and chat | One model call picks sources; the server checks them and writes the answer in the sources' words, with citations | Built (Codex) |
| Answer cache and history | Reuse a question's evidence and answer while the documents are unchanged; each person's recent questions | Built (Codex) |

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

## From question to answer

1. The route checks the person's access to the workspace, and to the document if one is chosen, before anything
   else. The question is at most 500 characters.
2. **Snapshot.** The database records what the answer will be based on: the workspace's `index_version` and a
   hash of every visible document's status and published generation. Only Ready documents are searched; the
   answer says how many are still processing or failed.
3. **Cache.** The key is the firm, workspace, chosen document, the question with spacing and case normalised,
   and the ranking version. An entry counts only if its snapshot still matches. A cached answer also needs the
   same model and answer version.
4. **Search.** BM25 ranks rows, clauses, paragraph blocks and facts, with extra weight for exact identifiers,
   named roles (seller, manufacturer), deadlines and document titles, and for every passage of a document that
   prints an identifier the question names. A row or clause brings its heading or
   table header for context. If the question asks for a manufacturer's GSTIN, facts that name the same printed
   party in another document are added (a registration certificate, for example). At most 8 items and 9,200
   characters go on.
5. **Answer from facts.** If the question asks for one structured value (a party, a GSTIN, the printed total, the
   original invoice) of one named document, and exactly one unflagged value is in the evidence, the server answers
   from that fact through the same checks as step 7, with no model call. Otherwise:
6. **Model.** Gemini sees only those numbered items, never earlier questions, and returns which items answer the
   question. It writes no answer text the person will see.
7. **Check and render.** The server accepts a choice only if the whole source sentence, or the checked value, is
   there and agrees on numbers, dates, units, negation and before/after. The answer is built from the source
   sentence or value, each with a link to its page, lines and box at that reading of the document. If any choice
   fails, no answer is shown and nothing is cached; the ranked passages still are.
8. **Save.** The message, and the answer if it is complete and every document is Ready, are saved in one
   transaction that first checks the snapshot again under a lock that publishing also takes. If a document was
   published meanwhile, the person is asked to ask again.

If Gemini is busy, out of quota, slow or not configured, questions answered from facts still are; others say so
and show the ranked passages, and the next question tries again. A model call is counted against the shared daily budget before it is made.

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
| Search with BM25 inside Postgres | No extra service or index to keep in step; access and snapshot checks sit next to the ranking | Word matching only; statistics are computed per question (see Scale) |
| Answer single structured values from facts, before the model | No model call, so they work without a key or quota and are faster; the same checks apply | Narrow: clear values of one named document, and only when every thing asked is recognised; anything else goes to the model |
| Keep BM25 after a 46-question benchmark | Held-out recall@8 21/22 at a 20 ms local median; the measured hybrid gain does not yet justify vectors on the free tier ([benchmark](../evaluation/retrieval/README.md)) | Questions with no shared words still miss (1 of 22 held-out) |
| The model picks sources, the server writes the answer | A model cannot misquote a deadline or swap two GSTINs if it writes no text | Answers read like quotations; a question needing reasoning across sources gets passages, not an answer |
| Cache bound to a snapshot, not a clock alone | A newly published reading can never be answered from an older one | Any publish in a workspace clears its reuse |
| Citations name the reading they came from | A link from an old answer cannot highlight a newer page | Old answers show "Citation superseded" after a document is read again |

## Scale

Planning assumptions: 1,000 firms, 5,000 accountants with 2,000 active a day, 20,000 documents and
40,000 questions a day. The free plans used here are for a demonstration, not for that load.

- **Built for it:** access checks are indexed lookups by firm and user, and the app holds no state,
  so it scales by adding instances.
- **Breaks first:** the two-job limit, then Auth server calls (one or more per request) and the database
  connection limit.
- **Next step at that size:** verify sessions locally from signed tokens, paid database compute, then
  separate workers for documents.
- **Search:** BM25 statistics (document frequencies, mean length) are computed for each uncached question over
  the selected Ready documents of one workspace. That is cheap at this app's caps (100 files and at most 2,000
  passages each, under 200 ms for a fixture workspace) and always exact, with nothing to rebuild on publish. It
  grows with the workspace. At a few thousand documents per workspace, keep per-generation term statistics
  updated on publish, or move to a search index such as `pg_search`, and add embeddings for questions that share
  no words with the answer. An offline [retrieval experiment](../evaluation/retrieval-experiment/README.md)
  measured this on a 55-question set: evidence was complete for 40 questions with BM25 (72.7%), 41 with dense
  retrieval alone (74.5%) and 46 with a BM25 + dense hybrid (83.6%, +10.9 points), at a warm p50 of 190 ms against
  55 ms for BM25 on a laptop, plus a model runtime in the request path. BM25 stays; dense-only is rejected;
  hybrid, behind a BM25 fallback, is the measured next step. Because those results informed the later grounding
  checks, the set is a regression set from here on, not an unseen holdout. 40,000 questions a day on the free model is far over its quota; repeated questions
  are served from the cache.

### Measured here, estimated beyond

| | Measured on the prototype (free plans) | Estimate for the planning load |
|---|---|---|
| Documents | 50 unique synthetic digital PDFs in one client (local stack): all Ready 21.7 s after the first of three selections, 51st refused ([capacity run](../evaluation/capacity/README.md)). 15 fixtures uploaded together: 298.8 s to all Ready with 2 workers; one digital PDF 1.7–22 s, one scan 8–35 s, including queueing | 20,000 a day, mostly in an 8-hour working day: about 0.7 a second, several times that at month-end |
| Pages read by the model | 7 calls for the 15 fixtures | If 30% of 60,000 pages are scans: about 18,000 calls a day |
| Questions | Ranking 88–109 ms; answer with a model call 3.7–5.3 s; reused answer 83 ms. Retrieval benchmark (local, 9 synthetic documents): median 20 ms. Answered from facts, no model: 128–183 ms (local) | 40,000 a day; at a 50% reuse rate about 20,000 model calls |
| Workers | 2 at once, 1 per firm | At about 10 s a document, 7–10 busy workers on average and 20–30 at peaks |

The estimates are arithmetic from these assumptions, not load tests.

### Capacity plan

1. **Model quota first.** About 38,000 calls a day is roughly 127 times this release's own cap of 300 calls a day
   (`model_calls_per_day`), or about 75 times the provider's free Flash-Lite allowance of 500. Move to a
   paid tier and keep counting calls in the database so the same per-firm and per-document caps hold.
2. **Separate document workers.** Run the existing worker code as its own service that pulls from the same
   queue. Raise the job limits to the worker count, keeping one per firm by default and allowing a larger
   per-firm share for big firms through `private.firm_limits`.
3. **Database.** Paid compute with a connection pooler. Verify sessions from signed tokens rather than one Auth
   call per request.
4. **Storage.** Originals grow by roughly 20,000 × 0.5 MB = 10 GB a day at an assumed average size. Use paid
   object storage with lifecycle rules; stored readings are about 60 KB a document (813 KiB for the 14 fixtures).
5. **Search.** Per-generation term statistics or a search index once a workspace reaches thousands of documents
   (above).

### Signals to watch

All are queries over tables that already exist. Each practice's owners and admins see the first four for their
own practice in **Processing health** on the overview ([LLD](../LLD/README.md#processing-health)); there is no
service-wide dashboard and no alerting.

| Signal | Source | Act when |
|---|---|---|
| Backlog: queued jobs, and the age of the oldest, overall and per firm | `private.jobs` (`state`, `created_at`, `firm_id`) | The oldest job waits more than a few minutes |
| Processing time and failures by code and stage | `private.jobs`, `documents.error_code`, `failed_stage` | A code that was rare becomes common |
| Model calls, refusals, 429/503 and deferrals; quota left | `private.model_calls` | Deferrals grow or the daily budget runs out before evening |
| Question latency and outcome mix (`answered`, `unverified`, `unavailable`) | `private.chat_messages` (result `elapsedMs`, `status`) | Latency rises or `unavailable` grows |
| Cache reuse rate | `private.search_cache`, `retrieval` and `generation` in results | Reuse falls after a ranking change |
| Stored bytes per firm and in total | `private.output_usage`, storage totals | A firm nears its cap |

### Fairness and shared limits

Every shared resource has a per-firm cap enforced in the database under a lock: one running job per firm, with
claims going to the firm served longest ago; 90 document model calls per firm per day and a share kept for chat;
100 chat calls per firm and 40 per person a day; 100 MB of files and 32 MiB of readings per firm. One firm's batch
therefore delays only that firm. A busy firm still waits for its own turn, which is the cost of this simple rule.

### When a dependency fails

| Failure | What happens |
|---|---|
| Gemini busy, rate limited or out of quota | Document jobs wait without using an attempt; questions show the ranked passages and say why there is no answer |
| Gemini refuses a page or returns something unusable | The page fails with a reason after three tries; earlier readings stay visible |
| Worker stops mid-document | The lease expires, the next worker continues after the last saved page |
| Storage or database error | Transient: retried with back-off, at most three attempts, never past 24 hours |
| Scheduler stops | Uploads and retries still start the worker directly; only interrupted work waits |

### Cost trade-offs

| Choice | Saves | Costs |
|---|---|---|
| Digital PDFs read by layout, the model only for pictures | Most pages need no model call | A layout reader to maintain; unusual layouts need rules |
| BM25 in Postgres, no vector store | No second service, no embedding calls, no index to keep in step | Questions that share no words with the answer can miss |
| One model call per question, answers reused for 15 minutes | Repeated questions cost nothing | Answers read as quotations |
| Queue in Postgres | No message broker | Throughput limited by the app's function time until workers are separated |
| Free plans | Nothing to pay | Quotas, a database that pauses after a week, and two workers

## Deployment and configuration

| Variable | Where | Needed |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser and server | Yes |
| `SUPABASE_SECRET_KEY` | Server only | Yes |
| `GEMINI_API_KEY` | Server only | No. Without it digital PDFs work, scans fail with `model_not_configured`, clear structured values are answered from extracted fields, and other questions show ranked evidence |
| `GEMINI_MODEL` | Server only | No; defaults to `gemini-3.5-flash-lite` |
| `JOB_RUNNER_SECRET` | Server and Vault, set by `npm run scheduler:configure` | No; without it only uploads start the worker |

**Scheduler.** Uploads start their own processing. To add the once-a-minute schedule that also finishes interrupted
work, link the Vercel project (`npx vercel link`), run `npm run scheduler:configure -- https://your-app.vercel.app`,
then deploy. It creates and stores a secret without showing it.

**Deploy.** Migrations go first (`npm run db:push`), then
`npx vercel deploy --prod --build-env BUILD_COMMIT=$(git rev-parse HEAD)`, so `/api/health` names the commit.

**Demo data.** `npm run seed:demo` adds two example practices and writes their logins to `.demo-credentials.json`,
which Git ignores.

## Known limits

- Unverified emails, no ownership transfer, no member or document removal, and no audit log.
- Requests are rate limited only on Supabase's sign-in and sign-up endpoints. Stored things are capped by the
  [limits](../LLD/README.md#limits).
- Signing out ends the session in this app at once. A copied access token still works against the read-only
  Data API until it expires, up to an hour later. Losing a role or assignment applies to it immediately.
- PDF forms are read as text: the visible text and the values of text and choice fields. Ticked boxes, radio
  buttons and note annotations are read only as pictures by the model, and fields are not kept as named
  form fields.
- Model readings of handwriting vary between calls. They are flagged for review, never trusted silently.
- Answer checks are deterministic rules over a limited set of sentence shapes, not proof that a source answers
  the question. Search matches words, not meaning.
- Boxes from the model are approximate, and passages do not carry boxes yet, only page and line range.
- PDF.js runs inside the request's process, so a hostile PDF can stop that one function. The lease returns the
  job to the queue and it fails after three attempts. A separate worker process would contain it better.
- Sign-up is open, so someone with many accounts could reserve much of the app's 650 MB for a while.
