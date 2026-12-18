# Practice Desk

A web app for accounting firms. Each firm keeps its clients in separate workspaces, uploads their
documents, and asks questions answered only from those documents.

**Live:** https://practice-desk-sable.vercel.app

**Status:** accounts, practices, client workspaces, roles, invite links, uploads and background processing
work. Digital PDFs are read by layout; scans, photos and handwriting by Gemini. Each document becomes a checked
record (invoice, credit note, GST registration, register, notice or agreement) whose totals are recalculated and
whose every value links back to its place on the page. An inspector shows the page, fields, rows, warnings and
text, and exports JSON. **Ask your documents** searches one client's Ready documents, or one of them, and
answers only in the documents' own words or from checked values, with a link to the exact place in each source.
If the model is unavailable it still shows the ranked passages.

| Practice overview | Document inspector | Ask your documents |
|---|---|---|
| ![Practice overview](docs/reports/phase-5-screenshots/03-practice-overview.png) | ![Inspector with a synthetic invoice](docs/reports/final-remediation-screenshots/synthetic-inspector.png) | ![Cited answer from a synthetic agreement](docs/reports/final-remediation-screenshots/synthetic-chat.png) |

## Five-minute review

**Live:** https://practice-desk-sable.vercel.app. Sign-ins for the five demo roles are supplied privately with the
submission. `/api/health` names the deployed build's commit.

**Walkthrough** ([demo guide](docs/submission/demo-guide.md), with ready-to-copy questions):

1. Open an invoice in Juniper Transit. The inspector shows the page, fields, rows, warnings and handwriting, each
   cited to its place on the page.
2. In Cedar Fulfilment, ask about a late cold-chain delivery. The answer is the agreement's own sentence from
   page 13, with a link to it.
3. In Meridian, ask who sold, who manufactured and the manufacturer's GSTIN. These are three different parties,
   from two documents.
4. Upload a file while asking questions. Ready documents keep answering, the new one joins once Ready, and the
   same bytes are not stored twice.
5. Sign in as the other practice, or as the accountant, and try to open what is not theirs: 404.

**Architecture.** One Next.js app on Vercel and one Supabase project. Postgres holds the data, row-level security,
the job queue, BM25 search and the cache. Every write goes through a database function that checks the actor's
role itself. A worker in the same app reads documents: PDF layout for digital pages, Gemini only for pictures.
It publishes each document atomically. Answers are chosen from ranked evidence, by the model or directly from
extracted fields, and the server shows only source sentences or checked values that it has verified.
[HLD](HLD/README.md) · [LLD](LLD/README.md).

**Strongest measured results** (each has its own denominator; [evaluation](docs/submission/evaluation.md)):

| Measure | Result |
|---|---|
| Supplied fixtures | 15/15 end as expected; 69/69 fields, 502/502 checked cells, 173/173 register rows, 14/14 warnings (saved-OCR replay; the live production run matched on outcomes and fields) |
| Unfamiliar synthetic layouts, first contact | Fields 21/32, rows 41/42, cells 25/25, register 34/34; the scan's 200.00 total mismatch and both handwritten marks found ([unfamiliar](evaluation/unfamiliar/README.md)) |
| Held-out retrieval questions | Recall@8 21/22; wrong selections accepted 0/5 (was 2/5 before Phase 7) ([benchmark](evaluation/retrieval/README.md)) |
| Tenant isolation | Every route and the Data API refuse other firms and unassigned clients; CI runs the full attack suite on every push |
| 50 PDFs in one client | All Ready in 21.7 s; the 51st refused; named invoices still found (local stack) ([capacity](evaluation/capacity/README.md)) |

**Important limitations.** Answer checks are rules over sentence shapes, not understanding. Search matches
words, so a question sharing no words with its answer can miss. Handwriting readings vary and are always flagged
for review. Everything runs on free plans with a small daily model quota. [More](#known-limits).

**Tests and reproducibility.** `npm test` needs no network. `npm run eval:unfamiliar` regenerates and scores the
synthetic documents. `npm run eval` scores the assignment fixtures if you supply them (`FIXTURES_DIR`).
`npm run eval:retrieval` and `npm run test:integration` need a Supabase stack. See [Check it](#check-it).

**AI tools and external APIs.** Claude Code, Codex and ChatGPT were used to plan, write, review and test the code
([details](#built-with)). The running app calls Google Gemini (free tier) to read pictures and to choose evidence
for answers. Other reports: [final audit](docs/reports/final-audit.md),
[remediation](docs/reports/final-remediation.md), [Phase 7](docs/reports/phase-7-competitive-hardening.md),
[requirements matrix](docs/submission/requirements-matrix.md),
[retrieval experiment](evaluation/retrieval-experiment/README.md).

## Run it

Needs Node 24 and a Supabase project.

```bash
npm ci
cp .env.example .env.local        # fill in your project's URL and keys
npx supabase link                 # choose your project
npx supabase config push          # applies the sign-up settings in supabase/config.jsonc
npm run db:push       # creates the tables, policies and functions
npm run dev
```

Uploads start their own processing. To add the once-a-minute schedule that also finishes interrupted work,
link the Vercel project (`npx vercel link`), run `npm run scheduler:configure -- https://your-app.vercel.app`,
then deploy. It creates and stores a secret without showing it.

| Variable | Where | Needed |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser and server | Yes |
| `SUPABASE_SECRET_KEY` | Server only | Yes |
| `GEMINI_API_KEY` | Server only; a free-tier key with billing off | No. Empty or absent: digital PDFs work, scans fail with `model_not_configured`, single structured values are answered from extracted fields, and other questions show ranked evidence and say the model is unavailable. A value that is set must look like a key |
| `GEMINI_MODEL` | Server only | No; defaults to `gemini-3.5-flash-lite` |
| `JOB_RUNNER_SECRET` | Server and Vault, set by `npm run scheduler:configure` | No; without it only uploads start the worker |

[`.env.example`](.env.example) has placeholders only. Real values go in `.env.local`, which Git ignores.

`npm run seed:demo` adds two example practices and writes their logins to `.demo-credentials.json`,
which Git ignores.

## Check it

| Command | What it does |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Static checks and the production build |
| `npm test` | Unit tests, including the answer checks; needs no network |
| `npm run test:integration` | Attacks the database and the built app using real signed-in sessions |
| `npm run eval`, `npm run eval:live` | Scores the supplied fixtures (set `FIXTURES_DIR`); see [evaluation](evaluation/README.md) |
| `npm run eval:unfamiliar` | Generates and scores original synthetic documents; no fixtures, network or keys |
| `npm run eval:retrieval` | Retrieval and answer-check benchmark against a stack holding the synthetic client; see [benchmark](evaluation/retrieval/README.md) |
| `node scripts/verify-release.mjs <config> [--model]` | Release check of a running deployment as the five demo people; see the script's header |

The search and answer suite (`tests/unit/chat-fixtures.test.ts`) runs the real fixtures through the reader,
the publish function and the ranking SQL in a throwaway local PostgreSQL. It is skipped unless
`PHASE4_TEST_DATABASE` names a loopback database with `phase4` in its name; see the
[retrieval report](docs/reports/phase-4-retrieval-chat.md#verification-and-integration).

**Latest results** ([offline](evaluation/results/offline.md)): 15/15 fixtures end as expected, 69/69 fields,
502/502 table cells under the right column, 173/173 register rows exact, 9/9 totals, 14/14 expected warnings and
no unexpected ones; 8 of 9 handwritten values match. Each measure has its own denominator; see
[evaluation](evaluation/README.md).

The integration tests create their own users and delete them afterwards. To aim them at a running
deployment, set `APP_URL`; that also runs the live scheduler tests. The queue tests need a database no worker
is using, so they run in CI, where everything is thrown away afterwards.

## How access is enforced

1. **The database decides what can be read.** Row-level security limits every signed-in user to
   their own firms and assigned workspaces.
2. **Nobody writes to tables directly, including the server.** Every change goes through a database
   function that only the server may call, and which checks the person's role in the same transaction.
3. **The schema refuses cross-firm links.** Composite foreign keys make them impossible to store.

| Role | Can do |
|---|---|
| Owner | Everything, including making admins. The creator is the only owner. |
| Admin | Open every client, add clients, assign people, invite accountants and client users |
| Accountant | Open the clients they are assigned to, upload, retry failed documents |
| Client user | Open their own workspace and upload |

## Built with

| Tool or service | Used for |
|---|---|
| Next.js 16, React 19, TypeScript | The app and its API |
| Supabase: Postgres, Auth, Storage, Vault, `pg_cron`, `pg_net` | Data, sign-in, files, secrets, schedule |
| Vercel (Hobby) | Hosting and functions |
| PDF.js, `@napi-rs/canvas` | Text and positions from PDFs; drawing pages and pictures |
| Tailwind CSS, shadcn/ui, Base UI, Lucide | Interface |
| Zod, Vitest, ESLint | Request checks, tests, linting |
| Google Gemini API (free tier, `gemini-3.5-flash-lite`) | Reading scans, photos, pictures and handwriting |
| Claude Code, ChatGPT, Codex | Planning, writing, reviewing and testing code. Codex wrote search, grounded answers and chat (`src/lib/retrieval`, `src/lib/answers`, `src/lib/chat`, the chat page and route, migrations `040000`–`060000`) and most of the Oxford Blue interface redesign (design tokens, fonts, app shell, overview, documents table, inspector and chat views). Claude Code took over the unfinished redesign, completed, integrated and verified it, reviewed and integrated Codex's chat work, wrote the rest, and prepared these submission documents. An independent final audit (Codex) and an offline retrieval experiment preceded the final remediation, which Claude Code carried out, as it did Phase 7 (synthetic evaluation, benchmark, answers from facts, processing health, release check). ChatGPT helped plan and review. |

## Known limits

- **Answers are checked by rules, not by understanding.** The model may only pick source sentences or checked
  values; the server shows them in the source's own words after checking numbers, dates, units, negation and
  before/after. It does not prove that a sentence answers the question, and it handles a limited set of sentence
  shapes. Anything it cannot check is withheld and the passages are shown instead.
- **Search matches words.** Ranking is BM25 over English word stems with a short list of related terms, so a
  question that shares no words with the answer can miss it.

- **The model's reading of handwriting varies** from call to call. Handwritten values are marked for review, and
  places it gives are approximate. The free quota (about 300 calls a day here) limits how many scans can be read.
- PDF forms are read as text: visible text and the values of text and choice fields. Ticked boxes, radio buttons
  and note annotations are read only as pictures by the model, and fields are not kept as named form fields.
- At most two documents are processed at once, and one per practice.
- A copied access token can still read through Supabase's Data API for up to an hour after sign-out.

- **Email addresses are not verified**, so that reviewers can sign up without an inbox. Nothing
  relies on them: invites are secret links, never matched by email. Production needs verification.
- Ownership cannot be transferred, and members and documents cannot be removed yet.
- Chat uses the free model quota shared with reading scans: at most one call per question, 40 per person and 100
  per practice a day. Single structured values of a named document are answered from extracted fields with no
  call. Answers are reused for 15 minutes while the documents stay the same.
- The free plans allow limited sign-ups per IP address and pause an unused database after a week.

More detail: [design](docs/plans/2026-12-16-practice-desk-design.md) · [HLD](HLD/README.md) ·
[LLD](LLD/README.md) · reports: [1](docs/reports/phase-1-implementation.md), [2](docs/reports/phase-2-implementation.md), [3](docs/reports/phase-3-implementation.md),
[4](docs/reports/phase-4-retrieval-chat.md), [4 integration](docs/reports/phase-4-integration.md),
[5 interface](docs/reports/phase-5-integration.md), [submission preparation](docs/reports/phase-6-submission-preparation.md),
[final audit](docs/reports/final-audit.md), [final remediation](docs/reports/final-remediation.md),
[Phase 7](docs/reports/phase-7-competitive-hardening.md)
