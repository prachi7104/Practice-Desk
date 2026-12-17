# Practice Desk

A web app for accounting firms. Each firm keeps its clients in separate workspaces, uploads their
documents, and will be able to ask questions answered only from those documents.

**Live:** https://practice-desk-sable.vercel.app

**Status:** accounts, practices, client workspaces, roles, invite links, uploads and background processing
work. Digital PDFs are read by layout; scans, photos and handwriting by Gemini. Each document becomes a checked
record (invoice, credit note, GST registration, register, notice or agreement) whose totals are recalculated and
whose every value links back to its place on the page. An inspector shows the page, fields, rows, warnings and
text, and exports JSON. Search and questions are **being built**.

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

`npm run seed:demo` adds two example practices and writes their logins to `.demo-credentials.json`,
which Git ignores.

## Check it

| Command | What it does |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Static checks and the production build |
| `npm test` | Unit tests; needs no network |
| `npm run test:integration` | Attacks the database and the built app using real signed-in sessions |
| `npm run eval`, `npm run eval:live` | Scores the supplied fixtures; see [evaluation](evaluation/README.md) |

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
| Claude Code, ChatGPT, Codex | Planning, writing and reviewing code |

## Known limits

- **The model's reading of handwriting varies** from call to call. Handwritten values are marked for review, and
  places it gives are approximate. The free quota (about 300 calls a day here) limits how many scans can be read.
- Filled-in PDF form fields are not read.
- At most two documents are processed at once, and one per practice.
- A copied access token can still read through Supabase's Data API for up to an hour after sign-out.

- **Email addresses are not verified**, so that reviewers can sign up without an inbox. Nothing
  relies on them: invites are secret links, never matched by email. Production needs verification.
- Ownership cannot be transferred, and members and documents cannot be removed yet.
- The free plans allow limited sign-ups per IP address and pause an unused database after a week.

More detail: [design](docs/plans/2026-12-16-practice-desk-design.md) · [HLD](HLD/README.md) ·
[LLD](LLD/README.md) · reports: [1](docs/reports/phase-1-implementation.md), [2](docs/reports/phase-2-implementation.md), [3](docs/reports/phase-3-implementation.md)
