@AGENTS.md

# Practice Desk

Multi-tenant document workspace for accounting firms. One Next.js app on Vercel, one Supabase project
(`uklwdmjdqydhudikczws`). Never touch any other Supabase project. Free plans only.

## Rules that keep tenants apart
- Reads use `createServerSupabase()` so row-level security applies.
- Writes use a `security definer` function: `service_role` execute only, `set search_path = ''`, takes
  `p_actor`, checks that actor's role itself. Wrap it in `src/lib/**/mutations.ts`.
- Every page and route starts with `requireUser`, `requireFirm` or `requireWorkspace`, then `requireRole`.
  No access is 404; wrong role is 403.
- New tables: enable RLS, grant only `select`, carry `firm_id`, and use composite foreign keys.
- Never take user, firm or role from the request. Request schemas are `z.strictObject`.
- No `loading.tsx` on a guarded page: it sends a 200 before access is checked.
- Document output is written only by the worker, with a lease token, and is readable only once published.
- Never log tokens, document text, emails or keys.

## Workflow
- Schema change: add a migration, `npm run db:push`, `npm run db:types`, add a security test.
- Applied migrations are never edited. Queue tests (`jobs.test.ts`) must not run against a database a worker uses.
- Before committing: `npm run typecheck && npm run lint && npm test && npm run build && npm run test:integration`.
- No fixture answers or vendor-specific rules in application code.
- No AI attribution in commits or pull requests.
