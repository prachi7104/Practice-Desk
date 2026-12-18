# Retrieval architecture experiment (BM25 vs dense vs hybrid)

> **Later (Phase 7):** the released ranking is now `bm25-5`. It ranks passages, and requested roles, of a document the question names by number above other documents'. A 46-question benchmark with tuning and held-out splits ([`evaluation/retrieval`](../retrieval/README.md)) kept BM25 and deferred hybrid retrieval, for the reasons given there. The results below are unchanged and refer to `bm25-3`.

Local, self-contained experiment comparing the released Practice Desk BM25 retrieval (`chat_retrieve`, `RETRIEVAL_VERSION = "bm25-3"`)
with dense and hybrid retrieval on the fixture pack. It needs **no hosted Supabase, no paid API, no Gemini quota and no network**.
Nothing here is imported by `src/`, and `.vercelignore` excludes `evaluation/` from deployments.

Results: `results/final-report.md` (decision), `results/comparison.md` (tables), `results/failure-analysis.md` (cases), `results/charts/`.

## What this copy contains

This is a curated copy of an experiment that was run in a separate, uncommitted worktree. Nothing in it is
imported by `src/`, it adds no runtime dependency, migration or embedding to the application, and
`.vercelignore` keeps `evaluation/` out of deployments.

**Included:** this README, the experiment source (`src/`, `sql/`, and the analysis scripts in `python/`), the
decision criteria and freeze record, the corpus manifest (file names, hashes and counts), aggregate metrics,
per-question metrics (`results/per-query-results.csv`: ids and scores only), the comparison, failure analysis,
grounding controls, security, performance and verification results, and the charts.

**Withheld**, because permission to redistribute material derived from the assignment's fixture pack has not
been established: the question set and its ground truth (`datasets/development.json`, `held-out.json`,
`expected-evidence.json`, `judgment-check.json`), the script that authored them (`python/author_benchmark.py`),
the raw rankings with candidate text (`results/raw-results.json`, 15 MB), and everything under `.work/` (fixture
copies, the PostgreSQL data directory, the corpus export, vectors, logs). Model weights were never part of the
experiment's files; they are downloaded by `sentence-transformers` on first use. Reproducing the benchmark
needs the withheld datasets and your own copy of the fixture pack; the reports and the per-question metrics can
be read without them. The reports quote a few short phrases, names and identifiers from the fixtures where a
failure cannot be explained otherwise.

**Decision.** Keep BM25 for this release. Dense retrieval alone is rejected: it did not beat BM25 overall and fell
on the known BM25 regression questions. Hybrid BM25 + dense is the measured future improvement, behind a BM25
fallback. On the 55 answerable held-out questions the final evidence was complete for 40 (72.7%) with BM25, 41
(74.5%; the report rounds 0.7455 to 0.746) with dense and 46 (83.6%) with hybrid, +10.9 points; warm p50 latency
was 55 ms for BM25 and 190 ms for hybrid on a laptop.

**Regression set, not a holdout.** The grounding findings in `results/grounding-controls.json` and
`results/failure-analysis.md` informed the application's later answer checks
([final remediation](../../docs/reports/final-remediation.md)). From then on the held-out questions are a
regression set: they no longer measure unseen performance.

## Layout

| Path | What it is |
|---|---|
| `datasets/` | Questions (`development.json`, `held-out.json`), judgments (`expected-evidence.json`), `corpus-manifest.json`, `freeze.json`, `decision-criteria.md`, `judgment-check.json` |
| `sql/00_supabase_stubs.sql` | Minimal `auth`, `storage`, `vault`, `cron`, `net` stand-ins so the released migrations apply to plain PostgreSQL |
| `src/setup-db.mjs`, `src/units-sql.mjs` | Recreate the loopback database, apply all released migrations, add `experiment.retrieval_units` (same scope check as `chat_retrieve`) |
| `src/corpus.run.ts` | Build the corpus with the released reader / extraction / facts / passages; insert probes |
| `src/judgments.run.ts` | Check every evidence group is satisfiable |
| `src/strategies.ts`, `src/metrics.ts`, `src/runner.ts` | BM25 (released RPC), dense (exact cosine over scoped units), hybrid (weighted RRF); metrics |
| `src/tune.run.ts` | Development-only tuning → `results/tuning.json` |
| `src/benchmark.run.ts` | All splits, all strategies → `results/raw-results.json`, `results/per-query-results.csv` |
| `src/security.run.ts`, `src/grounding.run.ts`, `src/perf.run.ts` | Isolation gate, controlled grounding tests, latency / memory / storage |
| `python/author_benchmark.py` | Questions, ground truth and the frozen split (seed 20261217) |
| `python/embed.py` | Offline sentence-transformers embedding (corpus, queries, JSON-lines server) |
| `python/analyze.py`, `python/charts.py`, `python/comparison.py`, `python/verify.py` | Aggregates + bootstrap, charts, comparison report, integrity checks |
| `.work/` (git-ignored) | Fixtures, PostgreSQL data directory, corpus export, vectors, logs |

## Environment used

Windows 11, 12 logical CPUs, 8 GB RAM · Node 24.11.0 · PostgreSQL 17 (`C:/Program Files/PostgreSQL/17/bin`, override with `PG_BIN`) ·
Python 3.10.9 with torch 2.12.0+cpu, sentence-transformers 5.4.1, transformers 5.7.0, numpy 2.2.6, matplotlib 3.10.8, psutil 7.2.2, PyMuPDF 1.26.7 ·
`pg` 8.23.1 (this folder's own `package.json`) · repository at `bfa93a1` with its `node_modules`.

Models (must already be in the local Hugging Face cache; `HF_HUB_OFFLINE=1` is forced):
`BAAI/bge-small-en-v1.5@5c38ec7c40`, `intfloat/e5-small-v2@ffb93f3bd4`, `BAAI/bge-base-en-v1.5@a5beb1e3e6`.
To fetch them once on a machine that may download: `python -c "from sentence_transformers import SentenceTransformer as S; [S(m) for m in ['BAAI/bge-small-en-v1.5','intfloat/e5-small-v2','BAAI/bge-base-en-v1.5']]"`.

Seeds and configuration: split seed 20261217 (dev fraction 0.25, grouped by need, stratified by category); bootstrap seed 7, 10,000 resamples;
embedding batch 32, max sequence 512, L2-normalised; candidate limit 32; hybrid chosen on development: RRF k=10, dense depth 64, weights 1:1, guard off.

## Reproduce

Run from the root of a Practice Desk checkout at `bfa93a1` unless a line says otherwise. Unzip the fixture pack to
`evaluation/retrieval-experiment/.work/fixtures/UBI_SDE_Dense_Demo_Fixtures` first.

1. Experiment dependencies (inside `evaluation/retrieval-experiment`):

```powershell
npm install
```

2. Local database (disposable cluster on 127.0.0.1:54399; run inside `evaluation/retrieval-experiment`):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\initdb.exe" -D .work\pgdata -U postgres -A trust
```

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D .work\pgdata -o "-p 54399 -h 127.0.0.1" -l .work\postgres.log start
```

```powershell
node src/setup-db.mjs
```

3. Benchmark questions and frozen split (inside `evaluation/retrieval-experiment`):

```powershell
python -E python/author_benchmark.py
```

4. Corpus and judgment check (repository root):

```powershell
npx vitest run --config evaluation/retrieval-experiment/vitest.config.mts evaluation/retrieval-experiment/src/corpus.run.ts
```

```powershell
npx vitest run --config evaluation/retrieval-experiment/vitest.config.mts evaluation/retrieval-experiment/src/judgments.run.ts
```

5. Vectors (inside `evaluation/retrieval-experiment`; repeat for `bge-small` and `e5-small`, and with `--input section` for the ablations):

```powershell
python -E python/embed.py corpus --model bge-base --input mirror
```

```powershell
python -E -c "import json; qs=[q['question'] for f in ['development','held-out'] for q in json.load(open(f'datasets/{f}.json',encoding='utf-8'))['questions']]; open('.work/all-questions.json','w',encoding='utf-8').write(json.dumps(qs))"
```

```powershell
python -E python/embed.py queries --model bge-base --questions .work/all-questions.json
```

6. Tuning on development only, then the held-out benchmark with all strategies (BM25, dense, hybrid and ablations), repository root:

```powershell
npx vitest run --config evaluation/retrieval-experiment/vitest.config.mts evaluation/retrieval-experiment/src/tune.run.ts
```

```powershell
npx vitest run --config evaluation/retrieval-experiment/vitest.config.mts evaluation/retrieval-experiment/src/benchmark.run.ts
```

7. Security, grounding and performance (repository root):

```powershell
npx vitest run --config evaluation/retrieval-experiment/vitest.config.mts evaluation/retrieval-experiment/src/security.run.ts evaluation/retrieval-experiment/src/grounding.run.ts evaluation/retrieval-experiment/src/perf.run.ts
```

8. Aggregates, charts, reports and checks (inside `evaluation/retrieval-experiment`):

```powershell
python -E python/analyze.py
```

```powershell
python -E python/charts.py
```

```powershell
python -E python/comparison.py
```

```powershell
python -E python/verify.py
```

9. Stop the database when done:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D .work\pgdata stop
```

Latency and memory figures depend on the machine; quality figures are deterministic for the same corpus, models and seeds
(`verify.py` re-checks the held-out hash, denominators, duplicate rows, tuning isolation, the security gate and the report numbers).
