# Practice Desk: design

Status: approved, with the corrections in the Phase 1 order. Submission closes Friday 18 December 2026, 6:00 pm IST; target is 5:00 pm.

Labels: **[Brief]** is required by UBI. **[Prachi]** is a decision she made. **[Call]** is a decision made in this document that she can overrule.

## 1. Intent

Practice Desk is a multi-tenant web app for accounting firms. Accountants upload client documents, see what was extracted and where it came from, and ask questions whose answers link to the source page. It is the take-home for UBI's SDE role.

Success means reviewers can:

- use it from a URL with no setup;
- upload a file it has never seen and get a useful result;
- fail to break firm or client isolation;
- hear Prachi explain and change any part of it in the interview.

**Goals**

- Every workflow in the brief works end to end on the deployed app.
- Failures are visible and recoverable.
- Every extracted value and every claim in an answer leads back to a source.

**Non-goals:** billing, spreadsheet import, GST registry checks, tax advice, manual correction of extracted values, real-time collaboration.

**It fails, even if it appears to work, if:**

- fixture answers, vendor names, SKU prefixes or coordinates are hard-coded;
- a model outage is reported as "not found";
- it shows a confident value that is not on the page;
- Prachi cannot explain a part of it.

## 2. Constraints

- Free tier only: no paid API, hosting or GPU. **[Prachi]**
- Vercel Hobby: 300 s per function, 4.5 MB request body, built-in cron once a day.
- Supabase free: 500 MB database, 1 GB files, two active projects (one is in use), pauses after about a week of inactivity.
- Gemini free quota is account-specific and unconfirmed. Third-party reports range from 20 requests a day (Flash) to about 500 (Flash-Lite).
- Free-tier Gemini content may be used by Google, so the upload screen says to use synthetic or shareable files only.

## 3. What was tested

These were throwaway scripts. None of that code carries over.

| Question | Result |
|---|---|
| Can PDF.js rebuild the tables in Node? | Yes. 30, 27, 14, 12, 173 and 3 rows; every taxable sum matches the printed value. 5 to 160 ms per file. |
| Does it work on an unseen layout? | Yes, on one synthetic invoice with different headings, right-aligned numbers, a wrapped description, missing cells and an explicit zero. One sample is not proof. |
| Can Node render a scanned PDF page? | Yes, locally: 1190 × 1683 px in 0.6 s. Not yet tested on Vercel. |
| Is the damaged PDF detected? | Yes: `InvalidPDFException`. |
| Does default Postgres text search work? | **No.** It requires every word to match and returned nothing for all six test questions, including the brief's own. |
| Does BM25 (keyword scoring that favours rare words) work? | Clause 13.2 ranks 1st for the brief's question. Clauses 9.2 and 23.2 also rank 1st for theirs. |
| What about paraphrases? | "How long do we have to file a claim if a cold chain delivery arrives late?" puts 13.2 at 12th, but its neighbour 13.1 is 1st. Returning the whole parent section recovers it. |
| Can a score cutoff detect "no answer"? | **No.** An unanswerable question scored 5.0; a valid one scored 4.9. |
| Are scheduler extensions available? | `pg_cron`, `pg_net` and Vault are all offered on the existing Supabase project. The full trigger is untested. |

**Still unproven, so first in the build:** the scheduler calling a deployed function, page rendering on Vercel, and Gemini's accuracy and quota on the seven image pages.

## 4. Approaches considered

| | Trade-off |
|---|---|
| **A.** Next.js + Python API and worker on Render | Best PDF libraries, but chat and API sleep when idle, on 0.1 CPU, with two deployments |
| **B.** One Next.js app on Vercel, Supabase for data and scheduling | One deployment, no sleeping server, close to SkillSync. Work must fit in short resumable runs |
| **C.** Next.js app + Python worker only | Chat stays fast, but two languages and slow processing |

**Chosen: B [Prachi].** C is the fallback only if the first build checks fail.

## 5. Architecture

```
Browser ──signed upload──────────────► Supabase Storage (private)
   │                                          ▲
   ▼                                          │
Next.js on Vercel                             │
   ├─ app + API (acts as the signed-in user) ─┤
   └─ job runner (service role) ──────────────┤──► Gemini (scans, answers)
        ▲                                     ▼
        └── every minute, if work is due ── Supabase Postgres
```

TypeScript, Next.js App Router, Supabase (Auth, Postgres, Storage), `pdfjs-dist`, `@napi-rs/canvas`, `sharp`, `zod`, `decimal.js`, Tailwind and shadcn/ui, Vitest. Vercel and Supabase both in Mumbai.

Each module has one job and can be tested alone:

| Module | Responsibility |
|---|---|
| `auth` | Who is calling and what they may access |
| `uploads` | Reserve, verify, deduplicate, enqueue |
| `jobs` | Claim, lease, checkpoint, retry, publish |
| `extraction` | Page to blocks and tables, then to typed records |
| `providers` | Gemini and Groq calls, quota budget, timeouts |
| `retrieval` | Search, context assembly, cache |
| `answers` | Prompt, response checks, citations |

## 6. Access control

**Roles:** `owner`, `admin`, `accountant`, `client`. Owners and admins reach every workspace in their firm. Accountants and clients reach only workspaces they are assigned to. **[Brief]**

| Action | Owner/admin | Assigned accountant | Assigned client user |
|---|---|---|---|
| Create workspaces, invite, assign | Yes | No | No |
| Upload, view, export, chat | Yes | Yes | Yes |
| Retry a failed document | Yes | Yes | No |

- Sign-up creates a user with no firm. The user then creates a practice or opens an invite. It never joins an existing firm automatically.
- **Invites are single-use secret links**, stored hashed, expiring in 7 days. The admin copies the link; no email is sent. They are not matched by email, because without email verification anyone could register an invited address. **[Call]**
- Email confirmation is off so reviewers can sign up immediately. **[Call]** The README says so.

**Two layers of enforcement:**

1. Every route calls `requireWorkspace(user, workspaceId)` or `requireDocument(user, documentId)`. Firm and workspace are always looked up, never taken from the request.
2. User-facing reads run with the user's own token, so row-level security applies even if a route check is missed.

**Row-level security grants reads only.** Signed-in users can reach Supabase directly with the public key, so letting them write would allow tampering with extracted data, job status or the cache. All writes go through server routes, which use the service role after the access check passes. `jobs`, `invites`, `uploads`, `search_cache` and `model_usage` have no user access at all.

Someone without access gets 404, so links don't reveal that a document exists. A member lacking the role for an action gets 403. **[Call]** The same rules cover files, status, extraction, exports, chat, search, citations and cache hits. Original files open through signed URLs that last 60 seconds and are issued after the check.

## 7. Data model

| Table | Key points |
|---|---|
| `firms`, `firm_memberships` | unique (firm, user); role |
| `workspaces`, `workspace_memberships` | workspace has `firm_id` and `index_version` |
| `invites` | token hash, firm, role, optional workspace, expiry, used_at |
| `uploads` | reservation made before the file is sent; expires after 1 hour |
| `documents` | unique (workspace_id, sha256); type, status, stage, failed_stage, error code, review flag |
| `document_pages` | unique (document_id, page_no); blocks with boxes, method used, warnings |
| `extractions` | one per document; typed JSON |
| `facts` | party, role, GSTIN, totals and references, each with page and anchor |
| `chunks` | clause, table row group or fact text; section, page, anchor, `tsvector` |
| `jobs` | one per document; attempts, next_attempt_at, lease token and expiry |
| `chat_sessions`, `chat_messages` | belong to one workspace and one user |
| `search_cache` | see section 11 |
| `model_usage` | calls per day by firm, purpose and model |

Every tenant table carries `firm_id` and `workspace_id`, with a composite foreign key to `workspaces (firm_id, id)`, so a row cannot point to another firm's workspace.

## 8. Upload and processing

**Limits [Call]:** PDF, PNG or JPEG; 10 MB per file; 60 pages; 20 files per batch; 50 PDFs per workspace **[Brief]**, plus 50 images.

**Upload**

1. `init` checks access, type, size and workspace limit, then returns a signed upload URL.
2. The browser sends the file straight to private storage, avoiding Vercel's 4.5 MB limit.
3. `finalize` reads the stored file, checks its real type and size, and computes SHA-256. It then locks the workspace row, checks the limit, and creates the document and job in one transaction.
4. It returns 202 with the document ID and starts the runner without waiting for it.

Same bytes again: 200 with the existing document ID, `duplicate: true`, and the extra file is deleted. If that document had Failed, the response says so and offers retry. Same name with different bytes: a new document. Wrong type or oversized: rejected at once. The runner deletes files from expired reservations. A damaged PDF is accepted, then fails in extraction, which shows isolation from other jobs.

**States**

```
Queued ─► Processing (extraction ─► indexing) ─► Ready
   ▲            │
   └─ retry ────┴─► Failed (stage + reason)
```

"Needs review" is a flag on a Ready document, not a state. A scan waiting for model quota shows as Queued with the reason and next attempt time.

**The runner**

- It starts after each upload and once a minute from Supabase, which first checks that work is due. The endpoint requires a secret.
- Claiming happens in one database function under a short lock: at most 2 jobs overall and 1 per firm, picking the firm served least recently.
- Each claim gets a new lease token, valid for 180 s and renewed after every page. Every write checks the token, so a worker that lost its lease cannot overwrite newer work.
- Pages are saved one at a time. The run stops cleanly after 120 s and the next one continues from the first unfinished page. A clean stop does not count as a failed attempt.
- Chunks and facts are written as unpublished. One final transaction replaces old output, marks the document Ready and raises `index_version`. Search reads only Ready documents.

**Failures**

| Failure | Behaviour |
|---|---|
| Timeout, 5xx, crash, expired lease | Up to 3 attempts, waiting 30 s then 2 min |
| Per-minute rate limit | Waits as instructed; not counted as an attempt |
| Daily quota used up | Waits for the next quota window; not counted; fails after 24 h with a clear reason |
| Damaged, encrypted or over 60 pages | Fails at once, no retries |
| Manual retry | Resets attempts and keeps finished pages |

**Demonstrating recovery:** with `DEMO_FAULTS=true`, owners can upload with "fail once in extraction" or "fail once in indexing". Reviewers can then watch a real retry. **[Call]**

## 9. Extraction

Each **page** is routed separately:

| Page | Path | Model calls |
|---|---|---|
| Selectable text | PDF.js positions → lines → blocks and tables | 0 |
| Image only, PNG, JPEG | Render or normalise → Gemini → same block and table format | 1, or 2 if the page is rotated |
| Text plus a large image | Text path, and Gemini for the image's annotations | 1 |

**Tables.** Header rows are found by common column names, columns by header position, and cells by nearest column edge. Wrapped text joins the row above, and repeated headers continue a table across pages. Both paths produce the same table format, so one set of rules turns tables into invoices.

**Scans.** Gemini returns text blocks, tables, boxes, handwriting and an explicit `illegible` marker, checked against a schema. If it reports rotation, the page is turned upright and read once more. The upright image is stored and shown in the viewer, so boxes line up; the original file stays available. Illegible areas become empty values plus a warning with a highlighted region.

**Document types:** invoice, credit note, GST registration, GST register, agreement, notice, other. "Other" still gets transcription and search.

**Unfamiliar digital invoices.** If the rules cannot find vendor, number, date or total, one Gemini call per document may propose them. Each proposal must quote text that really appears on the page, or it is dropped and flagged. **[Call]**

**Parties.** Seller, buyer, consignee, manufacturer and registrant are stored separately. An inline label such as `Manufacturer:` beats the heading of the box around it, because these invoices print the manufacturer inside "Ship to". A name is never treated as a unique identity: one register counterparty has 8 GSTINs.

**Checks** use decimal arithmetic:

- quantity × rate = amount, per row;
- rows = printed net or subtotal;
- net + tax + listed charges = printed total.

A mismatch keeps the printed value, stores the calculated one and raises a warning. Page subtotals are never used as the invoice total. Missing is `null`; zero is `"0.00"`.

**Output contract.** Amounts are strings. Every field, row and warning has this shape:

```json
{ "value": "273877.48", "reviewRequired": true,
  "source": { "documentId": "…", "page": 2, "anchor": "Amount due as printed", "box": [0.69, 0.63, 0.11, 0.02] } }
```

Boxes are fractions of the page: x, y, width, height. Boxes on scans come from the model, so the viewer labels them approximate.

## 10. Search and answers

There is one search path for every question. The pasted plan had a separate rule-based lookup for "simple" questions; that needs code to guess intent and breaks on new phrasing. Instead, facts are indexed as short passages ("Seller: Rivetlane Metals Distribution; GSTIN …; invoice RM-071") beside clauses and rows. **[Call]**

1. **Chunk** by clause when headings exist, otherwise by paragraph. Register rows are grouped by document number, with headers attached. The document title and section are indexed with each chunk.
2. **Search** with a BM25 function in SQL that matches any query word, filtered by workspace, Ready status and optional document. Identifiers such as GSTINs and invoice numbers also match exactly.
3. **Follow names once.** Party names in the top results trigger one exact lookup in `facts`. This links the Meridian invoice (manufacturer: Arcbeam) to Arcbeam's registration.
4. **Assemble** up to 8 passages, each with its parent section, from at least two documents when two match. The cap is about 3,000 tokens, so the whole agreement is never sent.
5. **Answer** with one Gemini call that returns separate claims, each with evidence IDs and a short quote, and a status: answered, partial, conflict or not found.
6. **Verify** in code: the evidence was retrieved for this question, the quote appears in it, and every number and GSTIN in the claim appears there too. Claims that fail are removed.

Document text is passed as quoted data, with instructions to ignore any commands inside it.

| Situation | What the user sees |
|---|---|
| Evidence does not answer it, or nothing matches | "Not found in the indexed documents" |
| Model unavailable | "Can't write an answer right now", plus the closest passages with citations |
| Other files still processing | The answer, plus "2 documents are still processing" |
| Passages conflict or one overrides another | Both citations and which one governs |

Scores cannot tell a weak match from no answer (section 3), so without a model the app never claims something is absent unless nothing matched.

**Chat.** Each question stands alone; earlier messages are shown but not sent to the model. Context therefore cannot leak between clients, but follow-ups like "and the other one?" won't work. This is a documented limitation. **[Call]** Users see only their own chats.

**Embeddings are left out.** Add them only if paraphrase tests fail after everything else works.

## 11. Reuse and model budget

**Cache key:** hash of firm, workspace, `index_version`, document filter, normalised question and search version. Answers are cached too, with model and prompt version added, because model calls are the scarcest resource.

- Access is checked before any lookup.
- A newly Ready document raises `index_version`, so old entries can no longer match.
- Entries last 15 minutes, up to 200 per workspace, oldest removed first.
- "Not found" answers are cached; model failures are not.
- The UI shows "Fresh" or "Reused" with the measured time.

**Model budget.** Daily limits come from configuration, set from Prachi's AI Studio page. 40% is reserved for chat so a large upload cannot block questions, and each firm has its own daily cap. Groq is an optional backup for answers only. **[Call]**

## 12. Screens

Active firm and client are always visible in the header.

```
┌ Harbour Ledger ▸ [Juniper Transit ▾] ───────────── Priya (accountant) ┐
│ Documents │ Ask │ Needs review (3) │ Members                          │
├──────────────────────────────────┬────────────────────────────────────┤
│ Who supplied our timber?         │ timber_scan.pdf      page 1 of 2   │
│                                  │ ┌────────────────────────────────┐ │
│ Cedarline Timber Company. [1]    │ │ SUPPLIER / BILLED FROM         │ │
│ GSTIN 05DEMOX0205T1ZX. [1]       │ │ ▓Legal name: Cedarline Timber▓ │ │
│                                  │ │ ▓GSTIN sample: 05DEMOX0205…  ▓ │ │
│ Fresh · 1 file processing        │ └────────────────────────────────┘ │
└──────────────────────────────────┴────────────────────────────────────┘
```

1. Sign up, sign in, create practice, accept invite
2. Workspaces: list and create
3. Documents: batch upload, live status, reason for failure, retry
4. Document: original beside transcription, fields, rows, warnings; JSON export
5. Ask: scope of one document or all, answers with citations that open the page
6. Needs review: all warnings in the workspace
7. Members: invite and assign
8. Processing (owners): queue length, oldest job, failures, model calls used today

Switching clients changes the URL and discards all client-side state.

## 13. Tests and evaluation

- **Unit tests** cover tables, checks, dedupe rules, status changes and answer verification.
- **Integration tests** run against a real Supabase database, because isolation and job claiming need real row-level security and parallel connections.
- **`npm run eval`** runs against the deployed app using temporary firms and writes `evaluation/report.md` with input, expected, observed and notes. Expected values live only in `evaluation/`.

| Area | Checks |
|---|---|
| Extraction | Juniper steel: 30 rows. Meridian steel: 27. Footwear: 14, seller Dockstep, manufacturer Lockstep. Credit note: 12 negative rows, linked to RM-071. Register: all 173 rows. Timber: ₹75 mismatch. Scanned PNG: ₹10 mismatch and illegible scribble flagged. Cedar handwritten log and rotated JPEG read correctly. Two layouts not in the ZIP. |
| Retrieval | 14-day deadline, page 13, clause 13.2, including a paraphrase. Service notice sets no deadline. Arcbeam's GSTIN cited from its registration. Mallowleaf's several GSTINs all reported. Unsupported question gets "not found". Steel question answered differently in Juniper and Meridian. |
| Recovery | Identical bytes deduplicated. Same name, new bytes accepted. Damaged PDF fails alone. Interrupted job resumes without duplicate output. Existing documents searchable during another upload. Model unavailable handled honestly. |
| Reuse | Repeat question reused; new Ready document forces a fresh search. |
| Security | Unassigned member and other firm both denied on every route and by direct database access. 50-PDF limit holds under parallel uploads. Instruction hidden in a document is ignored. |

**Demo data:** firm 1 has Juniper, Meridian and an intake workspace for folder 04; firm 2 has Cedar. Accounts: an owner for each firm, an accountant assigned only to Juniper, and a Juniper client user. Passwords are generated into a git-ignored file and go only in the private submission form.

## 14. Build order

1. **Prove the unknowns:** deployed skeleton, scheduler to function, page rendering on Vercel, Gemini on seven image pages, quota check.
2. **Access:** schema, row-level security, sign-up, firms, workspaces, invites, isolation tests.
3. **Processing:** upload, jobs, leases, retries, status screen.
4. **Extraction:** digital path, scans, checks, document screen.
5. **Search and chat:** BM25, name lookup, verified answers, cache, evidence viewer.
6. **Submission:** evaluation, `HLD/`, `LLD/`, README, demo data, release tag.

Deploy at the end of every step. `HLD/` and `LLD/` are written from this document and corrected to match what was built. The HLD starts from these stated assumptions: 1,000 firms, 5,000 accountants, 2,000 active a day, 20,000 documents a day averaging 5 pages, 30% of pages scanned, 40,000 questions a day. It also covers the capacity plan, backlog and slow-query signals, per-firm limits, provider outages, and storage, indexing and cost trade-offs. **[Brief]**

**If time runs short, cut in this order:** Groq backup, Processing screen, Needs review screen (warnings stay on each document), answer cache (evidence cache stays).

**Never cut:** isolation tests, atomic publishing, retry demonstration, citation checks, HLD/LLD, evaluation report.

## 15. Needed from Prachi

- A Gemini API key from AI Studio, placed in `.env.local`, and the daily limits shown there.
- Vercel sign-in.
- Approval to create one free Supabase project and one public GitHub repository.

## 16. Left to the builder

Component structure, exact SQL, prompt wording, visual styling within shadcn/ui, log format, and tuning of the numbers marked as initial settings (lease, budget, retry delays, passage counts).
