# Pre-registered criteria

Written on 2026-12-17 after the benchmark and its held-out split were frozen (`freeze.json`,
held-out SHA-256 `9930ec4a…`) and before any dense or hybrid result was computed on any question.

## Tuning (development set only, 19 new questions; known BM25 questions excluded)

1. Dense model and input format are chosen by mean **raw Recall@8** on the 17 answerable development questions;
   tie-break (within 0.01) by **MRR@8**, then by smaller model.
2. Hybrid parameters (RRF `k` ∈ {10, 30, 60}, dense depth ∈ {16, 32, 64}, weights BM25:dense ∈ {1:1, 1.5:1, 1:1.5},
   identifier guard on/off) are chosen by mean **final-evidence group coverage** (after `assembleEvidence`), tie-break
   by raw Recall@8, then MRR@8, then the simplest configuration (k=60, depth 32, 1:1, guard off).
3. Nothing from `held-out.json` results is read until every choice above is written to `results/tuning.json`.

## Architecture decision (held-out set, 61 questions; 55 answerable)

* **Security gate (mandatory).** Zero unauthorized or unpublished units returned by a strategy in every probe.
* **Correctness gate.** Relative to BM25 on held-out final evidence, a candidate must not lose complete evidence on
  any exact-identifier question, any seller/manufacturer (role) question, any clause question whose required clause
  BM25 delivers, or any multi-document question BM25 completes — more than one such loss fails the gate, and any
  single loss is reported individually.
* **Quality.** A change is "meaningful" if held-out complete-evidence rate or group coverage improves by
  ≥10 percentage points with a paired bootstrap 95% interval (grouped by information need) that excludes zero.
  Smaller or uncertain gains are reported as such and do not justify an architecture change on their own.
* **Practicality.** Free-tier deployability on the released stack (Vercel serverless + Supabase free), added
  dependencies, model size, per-query latency, backfill, failure recovery and maintenance are weighed after the
  measured quality result; a quality win that cannot run on the deployed stack is recorded as "future".
