# Practice Desk

**Document intelligence for accounting practices.**

Practice Desk helps accounting firms manage client documents, extract structured financial information, identify discrepancies and ask questions with verifiable source evidence.

**[Live Demo](https://practice-desk-sable.vercel.app)** · **[Demo Guide](docs/submission/demo-guide.md)** · **[HLD](HLD/README.md)** · **[LLD](LLD/README.md)** · **[Evaluation](docs/submission/evaluation.md)**

## Demo Credentials

Explore the application using five demo accounts across two independent accounting practices.

| Role | Email | Password |
|---|---|---|
| Rao & Menon — Owner | `ownera@practice-desk.example` | `fV6PwZtWn-R63NAr` |
| Rao & Menon — Admin | `admina@practice-desk.example` | `6J3yJBlkhU79n7Wb` |
| Rao & Menon — Accountant | `accountant@practice-desk.example` | `NKi0XKX3SsqfIeWd` |
| Rao & Menon — Client User | `client@practice-desk.example` | `R5mdvSK2kZ0Qc6dC` |
| Shah Ledger — Owner | `ownerb@practice-desk.example` | `hck3nuEL66pIeYvP` |

Start with the Rao & Menon owner account. Use the other accounts to explore role-based permissions, client-level restrictions and cross-firm isolation.

## Preview

| Practice Overview | Document Inspector | Ask AI |
|---|---|---|
| ![Overview](docs/reports/phase-5-screenshots/03-practice-overview.png) | ![Inspector](docs/reports/final-remediation-screenshots/synthetic-inspector.png) | ![Chat](docs/reports/final-remediation-screenshots/synthetic-chat.png) |

## Features

- **Multi-tenancy:** Isolated accounting practices, client workspaces and role-based access.
- **Document intelligence:** Digital PDF extraction, scanned-document OCR, structured tables and handwriting recognition.
- **Financial validation:** Recalculated totals, discrepancy detection and uncertainty flags.
- **Background processing:** Durable jobs, retries, checkpoints and content-based deduplication.
- **Evidence-grounded answers:** Document-scoped retrieval, validated answers and source citations.
- **Processing health:** Queue status, failure monitoring, model usage and cache metrics.

## Architecture

```mermaid
flowchart TD
    A[Next.js / Vercel] --> B[Supabase Auth and Storage]
    A --> C[(PostgreSQL)]
    C --> D[Background Worker]
    D --> E[PDF.js / Gemini OCR]
    E --> F[Extraction and Validation]
    F --> G[Atomic Index Publication]
    G --> C
    C --> H[BM25 and Structured Facts]
    H --> I[Grounded Answers and Citations]
```

The application uses a PostgreSQL-backed job queue instead of separate messaging infrastructure. Database-enforced authorization protects tenant boundaries, while snapshot-aware caching prevents outdated evidence from being reused.

**Tech stack:** Next.js, React, TypeScript, Tailwind CSS, Supabase, PostgreSQL, PDF.js, Gemini, Vitest and Vercel.

## Evaluation Highlights

| Check | Result |
|---|---:|
| Supplied fixture outcomes | 15/15 |
| Expected fields | 69/69 |
| Evaluated table cells | 502/502 |
| GST register rows | 173/173 |
| Unfamiliar document fields after improvements | 40/41 |
| Held-out retrieval Recall@8 | 21/22 |
| Production authorization checks | 8/8 |
| Production concurrency checks | 14/14 |
| Production overlap checks | 6/6 |
| Final production model-only verification | 18/19 |

Results include local evaluation, saved-OCR replay and production verification across documented builds. See the [evaluation report](docs/submission/evaluation.md) for methodology, denominators and remaining limitations.

## Getting Started

**Requirements:** Node.js 24, Supabase project and an optional Gemini API key.

```bash
git clone https://github.com/prachi7104/Practice-Desk.git
cd Practice-Desk
npm ci
cp .env.example .env.local
```

Configure your environment using [`.env.example`](.env.example), then run:

```bash
npx supabase link
npx supabase config push
npm run db:push
npm run dev
```

Open `http://localhost:3000`.

Scheduler configuration and deployment details are documented in the [HLD](HLD/README.md).

## Testing

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run eval:unfamiliar
npm run eval:heldout
```

See the [evaluation guide](evaluation/README.md) for fixture-based testing and the [retrieval benchmark](evaluation/retrieval/README.md).

## Limitations

OCR may misread degraded text or handwriting, and difficult paraphrases may require more precise queries. Unverified answers are withheld rather than guessed.

The prototype uses free-tier infrastructure; production scaling and further retrieval improvements are discussed in the HLD.

## Documentation

- [Reviewer walkthrough](docs/submission/demo-guide.md)
- [High-level design](HLD/README.md)
- [Low-level design and API contracts](LLD/README.md)
- [Evaluation and verification](docs/submission/evaluation.md)
- [Assignment requirements matrix](docs/submission/requirements-matrix.md)

## AI and Tool Disclosure

Google Gemini is used for visual extraction and evidence selection. Claude Code assisted with implementation and testing.
