"""Aggregates, paired grouped bootstrap and per-question deltas from results/raw-results.json.

  python -E python/analyze.py        -> results/aggregate-results.json (+ console summary)
Bootstrap: 10,000 resamples of information-need groups (seed 7), paired across strategies.
"""
import json
import random
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "results"
SEED, B = 7, 10_000
PRIMARY = ["bm25", "dense", "hybrid"]
RAW = ["hit1", "hit3", "hit5", "hit8", "precision5", "recall5", "recall8", "mrr8", "ndcg8", "complete8", "distractorAboveFirstRelevant"]
FINAL = ["groupCoverage", "complete", "correctDocument", "correctPage", "correctClause", "identifierEvidence", "roleEvidence"]
CATEGORY_LABEL = {"direct": "Direct factual", "paraphrase": "Low-overlap paraphrase", "identifier": "Exact identifier",
                  "clause": "Contract clause", "multidoc": "Multi-document", "ambiguity": "Ambiguity / conflict",
                  "unsupported": "Unsupported", "financial": "Financial (tag)"}


def load():
    data = json.loads((RES / "raw-results.json").read_text(encoding="utf-8"))
    qs = {}
    for f in ["development.json", "held-out.json"]:
        for q in json.loads((ROOT / "datasets" / f).read_text(encoding="utf-8"))["questions"]:
            qs[q["id"]] = q
    return data, qs


def mean(xs):
    xs = [x for x in xs if x is not None]
    return (sum(xs) / len(xs), len(xs)) if xs else (None, 0)


def metric(row, name):
    if name in FINAL:
        return row["evidenceMetrics"].get(name)
    if name.startswith("final_"):
        return (row["final"] or {}).get(name[6:])
    return (row["raw"] or {}).get(name)


def summarize(rows, names):
    out = {}
    for n in names:
        m, count = mean([metric(r, n) for r in rows])
        out[n] = {"value": None if m is None else round(m, 4), "n": count}
    return out


def bootstrap(by_q, a, b, name, ids, needs):
    """Paired difference b - a, resampling information-need groups."""
    pairs = {i: (metric(by_q[(i, a)], name), metric(by_q[(i, b)], name)) for i in ids}
    pairs = {i: p for i, p in pairs.items() if p[0] is not None and p[1] is not None}
    groups = defaultdict(list)
    for i in pairs:
        groups[needs[i]].append(i)
    keys = sorted(groups)
    if not keys:
        return None
    observed = sum(pairs[i][1] - pairs[i][0] for i in pairs) / len(pairs)
    rng = random.Random(SEED)
    stats = []
    for _ in range(B):
        sample = [i for g in (rng.choice(keys) for _ in keys) for i in groups[g]]
        stats.append(sum(pairs[i][1] - pairs[i][0] for i in sample) / len(sample))
    stats.sort()
    improved = sum(1 for p in pairs.values() if p[1] > p[0] + 1e-12)
    regressed = sum(1 for p in pairs.values() if p[1] < p[0] - 1e-12)
    base = sum(p[0] for p in pairs.values()) / len(pairs)
    return {"diff_pp": round(100 * observed, 1), "ci95_pp": [round(100 * stats[int(0.025 * B)], 1), round(100 * stats[int(0.975 * B) - 1], 1)],
            "relative_pct": round(100 * observed / base, 1) if base else None, "n": len(pairs), "needGroups": len(keys),
            "improved": improved, "regressed": regressed, "unchanged": len(pairs) - improved - regressed}


def main():
    data, qs = load()
    rows = data["rows"]
    strategies = data["strategies"]
    by_q = {(r["questionId"], r["strategy"]): r for r in rows}
    needs = {i: q["need"] for i, q in qs.items()}
    splits = {"held-out": [i for i, q in qs.items() if q["split"] == "held-out"],
              "development": [i for i, q in qs.items() if q["split"] == "development"],
              "known": [i for i, q in qs.items() if q["split"] == "known"]}
    answerable = lambda ids: [i for i in ids if qs[i]["answerable"]]
    agg = {"denominators": {s: {"questions": len(ids), "answerable": len(answerable(ids)), "unsupported": len(ids) - len(answerable(ids))}
                            for s, ids in splits.items()}, "bySplit": {}, "byCategory": {}, "byDifficulty": {}, "byKnownNeed": {},
           "byOverlap": {}, "bootstrap": {}, "unsupported": {}, "grounding": {}, "rawVsFinal": {}}
    for split, ids in splits.items():
        agg["bySplit"][split] = {s: {"raw": summarize([by_q[(i, s)] for i in answerable(ids)], RAW),
                                     "final": summarize([by_q[(i, s)] for i in answerable(ids)], FINAL + ["final_recall8", "final_mrr8"])}
                                 for s in strategies}
    held = answerable(splits["held-out"])
    for cat in ["direct", "paraphrase", "identifier", "clause", "multidoc", "ambiguity", "financial"]:
        ids = [i for i in held if (qs[i]["category"] == cat or (cat == "financial" and "financial" in qs[i]["tags"]))]
        agg["byCategory"][cat] = {"n": len(ids), **{s: {**summarize([by_q[(i, s)] for i in ids], ["hit1", "recall8", "mrr8"]),
                                                        **summarize([by_q[(i, s)] for i in ids], ["groupCoverage", "complete"])} for s in strategies}}
    for d in ["easy", "medium", "hard"]:
        ids = [i for i in held if qs[i]["difficulty"] == d]
        agg["byDifficulty"][d] = {"n": len(ids), **{s: summarize([by_q[(i, s)] for i in ids], ["recall8", "mrr8", "groupCoverage", "complete"]) for s in PRIMARY}}
    for flag in [True, False]:
        ids = [i for i in held if qs[i]["bm25KnownNeed"] == flag]
        agg["byKnownNeed"][str(flag)] = {"n": len(ids), **{s: summarize([by_q[(i, s)] for i in ids], ["recall8", "mrr8", "groupCoverage", "complete"]) for s in PRIMARY}}
    for ov in ["low", "normal"]:
        ids = [i for i in held if qs[i]["lexicalOverlap"] == ov]
        agg["byOverlap"][ov] = {"n": len(ids), **{s: summarize([by_q[(i, s)] for i in ids], ["recall8", "mrr8", "groupCoverage", "complete"]) for s in PRIMARY}}
    for split in ["held-out", "development", "known"]:
        ids = answerable(splits[split])
        agg["bootstrap"][split] = {}
        for a, b in [("bm25", "dense"), ("bm25", "hybrid"), ("dense", "hybrid")] + [("bm25", s) for s in strategies if s not in PRIMARY]:
            agg["bootstrap"][split][f"{b} - {a}"] = {n: bootstrap(by_q, a, b, n, ids, needs) for n in
                                                     ["recall8", "mrr8", "hit1", "ndcg8", "groupCoverage", "complete"]}
    # Category-level paired changes on held-out (no CI: small n).
    agg["categoryChanges"] = {}
    for cat in ["direct", "paraphrase", "identifier", "clause", "multidoc", "ambiguity"]:
        ids = [i for i in held if qs[i]["category"] == cat]
        agg["categoryChanges"][cat] = {f"{b} vs bm25": {n: (lambda r: {k: r[k] for k in ["diff_pp", "improved", "regressed", "unchanged", "n"]} if r else None)(
            bootstrap(by_q, "bm25", b, n, ids, needs)) for n in ["recall8", "groupCoverage", "complete"]} for b in ["dense", "hybrid"]}
    # Raw ranking vs final evidence: does assembly change what survives?
    for s in strategies:
        ids = held
        diffs = [(i, metric(by_q[(i, s)], "recall8"), metric(by_q[(i, s)], "groupCoverage")) for i in ids]
        agg["rawVsFinal"][s] = {"finalBetter": [i for i, r, f in diffs if f > r + 1e-9], "finalWorse": [i for i, r, f in diffs if f < r - 1e-9],
                                "rawRecall32": mean([len({g for c in by_q[(i, s)]["candidates"] for g in c["groups"]}) / max(1, len(by_q[(i, s)]["raw"]["groupRanks"])) for i in ids])[0]}
    # Unsupported behavior.
    for split, ids in splits.items():
        un = [i for i in ids if not qs[i]["answerable"]]
        agg["unsupported"][split] = {s: {
            "questions": len(un),
            "returnedAnyCandidate": sum(1 for i in un if by_q[(i, s)]["candidates"]),
            "meanEvidence": mean([len(by_q[(i, s)]["evidence"]) for i in un])[0],
            "questionsWithAcceptedSelection": sum(1 for i in un if (by_q[(i, s)]["worst"] or {}).get("selectionsAccepted")),
            "selectionsTried": sum((by_q[(i, s)]["worst"] or {}).get("selectionsTried", 0) for i in un),
            "selectionsAccepted": sum((by_q[(i, s)]["worst"] or {}).get("selectionsAccepted", 0) for i in un),
            "perQuestion": {i: {"candidates": len(by_q[(i, s)]["candidates"]), "evidence": len(by_q[(i, s)]["evidence"]),
                                "topScore": by_q[(i, s)]["candidates"][0]["score"] if by_q[(i, s)]["candidates"] else None,
                                "accepted": (by_q[(i, s)]["worst"] or {}).get("selectionsAccepted"),
                                "examples": (by_q[(i, s)]["worst"] or {}).get("examples")} for i in un}} for s in PRIMARY}
    # Grounding compatibility.
    for split, ids in splits.items():
        probed = [i for i in answerable(ids) if by_q[(i, "bm25")]["grounding"]]
        agg["grounding"][split] = {s: {"questionsWithProbes": len(probed),
                                       "evidenceAvailable": sum(1 for i in probed if by_q[(i, s)]["grounding"]["available"]),
                                       "acceptedAnswered": sum(1 for i in probed if by_q[(i, s)]["grounding"]["status"] == "answered"),
                                       "acceptedPartial": sum(1 for i in probed if by_q[(i, s)]["grounding"]["status"] == "partial"),
                                       "rejectedDespiteEvidence": [i for i in probed if by_q[(i, s)]["grounding"]["status"] == "rejected"],
                                       "missing": [i for i in probed if not by_q[(i, s)]["grounding"]["available"]]} for s in PRIMARY}
    # Per-question deltas on held-out for the primary strategies.
    agg["perQuestionHeldOut"] = {i: {s: {"recall8": metric(by_q[(i, s)], "recall8"), "mrr8": metric(by_q[(i, s)], "mrr8"),
                                         "coverage": metric(by_q[(i, s)], "groupCoverage"), "complete": metric(by_q[(i, s)], "complete"),
                                         "firstRank": (by_q[(i, s)]["raw"] or {}).get("firstRelevantRank")} for s in PRIMARY}
                                 for i in held}
    (RES / "aggregate-results.json").write_text(json.dumps(agg, indent=1), encoding="utf-8")

    def line(split, s):
        r, f = agg["bySplit"][split][s]["raw"], agg["bySplit"][split][s]["final"]
        return (f"{split:11} {s:24} n={r['recall8']['n']:2} H@1 {r['hit1']['value']:.3f} H@3 {r['hit3']['value']:.3f} H@5 {r['hit5']['value']:.3f} "
                f"H@8 {r['hit8']['value']:.3f} P@5 {r['precision5']['value']:.3f} R@5 {r['recall5']['value']:.3f} R@8 {r['recall8']['value']:.3f} "
                f"MRR {r['mrr8']['value']:.3f} nDCG {r['ndcg8']['value']:.3f} | cov {f['groupCoverage']['value']:.3f} complete {f['complete']['value']:.3f}")
    for split in ["held-out", "development", "known"]:
        for s in strategies:
            print(line(split, s))
    for k, v in agg["bootstrap"]["held-out"].items():
        if k in ("dense - bm25", "hybrid - bm25", "hybrid - dense"):
            print(k, {n: (x["diff_pp"], x["ci95_pp"], x["improved"], x["regressed"]) for n, x in v.items() if x})


if __name__ == "__main__":
    main()
