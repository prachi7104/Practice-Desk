"""Integrity checks for the retrieval experiment. Exits non-zero on any failure.

Checks: frozen held-out hash; tuning used no held-out question; denominators; no duplicated rows; CSV matches raw
results; every strategy answered every question; security gate; pre-registered correctness gate (computed here);
and every number quoted in the reports that is listed in CLAIMS matches the aggregates.
Run:  python -E python/verify.py
"""
import csv
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
D, R = ROOT / "datasets", ROOT / "results"
load = lambda p: json.loads(p.read_text(encoding="utf-8"))
failures, report = [], {}


def check(name, ok, detail=""):
    report[name] = {"ok": bool(ok), "detail": detail}
    if not ok:
        failures.append(f"{name}: {detail}")


# 1. Frozen held-out set.
freeze = load(D / "freeze.json")
raw = load(R / "raw-results.json")
J = load(D / "expected-evidence.json")["judgments"]
# Same construction as author_benchmark.py: held-out file bytes + its evidence groups (sorted-key JSON).
held_q = load(D / "held-out.json")["questions"]
held_hash = hashlib.sha256((D / "held-out.json").read_bytes()
                           + json.dumps({q["id"]: J[q["id"]]["groups"] for q in held_q}, sort_keys=True).encode()).hexdigest()
check("held-out hash matches freeze.json", held_hash == freeze["heldOutSha256"], held_hash)
check("raw-results recorded the frozen hash", raw["frozenHeldOutHash"] == freeze["heldOutSha256"], raw["frozenHeldOutHash"])

held = load(D / "held-out.json")["questions"]
dev = load(D / "development.json")["questions"]
held_ids = {q["id"] for q in held}
dev_ids = {q["id"] for q in dev}
check("development and held-out are disjoint", not (held_ids & dev_ids), sorted(held_ids & dev_ids))
needs = {q["id"]: q.get("need") for q in held + dev}
shared_needs = {needs[q] for q in held_ids} & {needs[q] for q in dev_ids if not q.startswith("K")}
check("no information need is split across development and held-out", not shared_needs, sorted(shared_needs))

# 2. Tuning never saw held-out questions.
tuning = load(R / "tuning.json")
tuned = set(tuning.get("perQuestion", {}).keys()) if isinstance(tuning.get("perQuestion"), dict) else \
    {row.get("id") for row in tuning.get("perQuestion", [])}
tuning_text = json.dumps(tuning)
leaked = sorted(i for i in held_ids if re.search(rf'"{i}"', tuning_text))
check("tuning.json references no held-out question id", not leaked, leaked)
check("tuning used only development questions", tuned <= {q for q in dev_ids if not q.startswith("K")}, sorted(tuned - dev_ids)[:5])

# 3. Rows, duplicates, denominators.
rows = raw["rows"]
keys = Counter((r["questionId"], r["strategy"]) for r in rows)
dups = [k for k, c in keys.items() if c > 1]
check("no duplicated (question, strategy) rows", not dups, dups[:5])
strategies = sorted({r["strategy"] for r in rows})
qids = sorted({r["questionId"] for r in rows})
check("every strategy has every question", len(rows) == len(strategies) * len(qids), f"{len(rows)} rows = {len(strategies)} × {len(qids)}")
with (R / "per-query-results.csv").open(encoding="utf-8") as fh:
    csv_rows = list(csv.DictReader(fh))
check("CSV row count equals raw rows", len(csv_rows) == len(rows), f"{len(csv_rows)} vs {len(rows)}")
check("CSV has no duplicated rows", len({(r["questionId"], r["strategy"]) for r in csv_rows}) == len(csv_rows))
agg = load(R / "aggregate-results.json")
den = agg["denominators"]
answerable = {s: sum(1 for q in qs if J[q["id"]]["answerable"]) for s, qs in (("held-out", held), ("development", [q for q in dev if not q["id"].startswith("K")]))}
check("held-out denominators", den["held-out"] == {"questions": 61, "answerable": answerable["held-out"], "unsupported": 61 - answerable["held-out"]}, den["held-out"])
for split, n in (("held-out", den["held-out"]["answerable"]), ("development", den["development"]["answerable"]), ("known", den["known"]["answerable"])):
    bad = [(s, m) for s, v in agg["bySplit"][split].items() for part in ("raw", "final") for m, x in v[part].items()
           if m not in ("correctClause", "identifierEvidence", "roleEvidence") and x["n"] != n]
    check(f"{split}: every whole-set metric uses n={n}", not bad, bad[:5])
check("bootstrap n matches held-out answerable", all(x["n"] == den["held-out"]["answerable"] for c in agg["bootstrap"]["held-out"].values() for x in c.values()))

# 3b. Every candidate and evidence item in every benchmark row came from the question's own workspace and was eligible.
corpus = json.loads((ROOT / ".work" / "corpus.json").read_text(encoding="utf-8"))
unit_ws = {u["id"]: u["workspaceKey"] for u in corpus["units"]}
shadow = {u["id"] for u in corpus["shadow"]}
qws = {q["id"]: q["workspace"] for q in held + dev}
markers = ("PROBEFAILED7731", "PROBEPROCESSING5529", "PROBEOLDGEN4410", "PROBEOTHERFIRM8812", "PROBEQUARRY3307")
bad_scope = [(r["questionId"], r["strategy"], x["id"]) for r in rows for x in r["candidates"] + r["evidence"]
             if unit_ws.get(x["id"]) != qws[r["questionId"]] or x["id"] in shadow or any(m in x["text"] for m in markers)]
check("benchmark rows retrieved only authorised, eligible units", not bad_scope,
      f"{len(bad_scope)} out-of-scope items, e.g. {bad_scope[:3]}")
report["scopeChecked"] = {"items": sum(len(r["candidates"]) + len(r["evidence"]) for r in rows)}

# 4. Security gate.
sec = load(R / "security.json")
check("security gate PASS", sec["gate"] == "PASS" and all(c["pass"] for c in sec["cases"]), sec["gate"])
check("security positive controls are retrievable when unscoped", all(c.get("unscopedGlobalDenseRank", c.get("bm25RankInsideItsOwnScope")) == 1
                                                                       for c in sec["positiveControls"]))

# 5. Pre-registered correctness gate, recomputed from per-query rows.
by = {(r["questionId"], r["strategy"]): r for r in csv_rows}
cat = {q["id"]: q["category"] for q in held}
def gated(qid):
    j = J[qid]
    kinds = []
    if cat[qid] == "identifier": kinds.append("identifier")
    if any(g["role"] for g in j["groups"]): kinds.append("role")
    if cat[qid] == "clause": kinds.append("clause")
    if cat[qid] == "multidoc" or j.get("multiSource"): kinds.append("multi-document")
    return kinds
gate = {}
for s in ("dense", "hybrid", "dense:bge-small", "hybrid:bge-small", "hybrid:k60-d32", "hybrid:+guard"):
    losses = [(q, gated(q)) for q in sorted(held_ids) if J[q]["answerable"] and gated(q)
              and by[(q, "bm25")]["complete"] == "1" and by[(q, s)]["complete"] != "1"]
    gate[s] = {"losses": losses, "verdict": "PASS" if len(losses) <= 1 else "FAIL"}
report["correctnessGate"] = gate

# 6. Numbers quoted in reports.
h = agg["bySplit"]["held-out"]
b = agg["bootstrap"]["held-out"]
f2 = lambda x: f"{x:.3f}"
CLAIMS = [
    ("final-report.md", f2(h["bm25"]["final"]["complete"]["value"])), ("final-report.md", f2(h["hybrid"]["final"]["complete"]["value"])),
    ("final-report.md", f2(h["dense"]["final"]["complete"]["value"])), ("final-report.md", f2(h["hybrid"]["final"]["groupCoverage"]["value"])),
    ("final-report.md", f2(h["bm25"]["final"]["groupCoverage"]["value"])), ("final-report.md", f2(h["hybrid"]["raw"]["recall8"]["value"])),
    ("final-report.md", f"+{b['hybrid - bm25']['complete']['diff_pp']}"), ("final-report.md", str(b["hybrid - bm25"]["complete"]["ci95_pp"][0])),
    ("final-report.md", f"+{b['hybrid - bm25']['groupCoverage']['diff_pp']}"), ("final-report.md", str(b["dense - bm25"]["hit1"]["diff_pp"])),
    ("final-report.md", f"{load(R / 'performance.json')['warmLatencyMs']['hybrid']['endToEnd']['p50']:.0f} ms"),
    ("final-report.md", f"{load(R / 'performance.json')['warmLatencyMs']['bm25']['endToEnd']['p50']:.0f} ms"),
    ("final-report.md", freeze["heldOutSha256"]),
]
missing = []
for name, token in CLAIMS:
    p = R / name
    if not p.exists() or token not in p.read_text(encoding="utf-8"):
        missing.append(f"{name}: {token}")
check("report numbers match aggregates", not missing, missing)

(R / "verification.json").write_text(json.dumps({"failures": failures, "checks": report}, indent=1), encoding="utf-8")
for k, v in report.items():
    if k == "scopeChecked":
        print(f"  scope check covered {v['items']:,} candidate and evidence items")
    elif k == "correctnessGate":
        for s, g in v.items():
            print(f"  correctness gate {s:18s} {g['verdict']}  losses={[q for q, _ in g['losses']]}")
    else:
        print(("PASS " if v["ok"] else "FAIL ") + k + (f"  ({v['detail']})" if v["detail"] and not v["ok"] else ""))
sys.exit(1 if failures else 0)
