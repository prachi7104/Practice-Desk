# Practice Desk

A web app for accounting firms. Each firm keeps its clients in separate workspaces, uploads their
documents, corrects what was read from them, and asks questions answered only from those documents.

**Live:** https://practice-desk-sable.vercel.app

**Status:** Phase 1 complete. Sign-up, practices, client workspaces, roles and invite links work.
Uploading, extraction and questions are not built yet.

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

`npm run seed:demo` adds two example practices and writes their logins to `.demo-credentials.json`,
which Git ignores.

## Check it

| Command | What it does |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | Static checks and the production build |
| `npm test` | Unit tests; needs no network |
| `npm run test:integration` | Attacks the database and the built app using real signed-in sessions |

The integration tests create their own users and delete them afterwards. To aim them at a running
deployment, set `APP_URL`.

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
| Accountant | Open the clients they are assigned to |
| Client user | Open their own workspace |

## Known limits

- **Email addresses are not verified**, so that reviewers can sign up without an inbox. Nothing
  relies on them: invites are secret links, never matched by email. Production needs verification.
- Ownership cannot be transferred, and members cannot be removed from a firm yet.
- The free plans allow limited sign-ups per IP address and pause an unused database after a week.

More detail: [design](docs/plans/2026-12-16-practice-desk-design.md) · [HLD](HLD/README.md) ·
[LLD](LLD/README.md) · [Phase 1 report](docs/reports/phase-1-implementation.md)
