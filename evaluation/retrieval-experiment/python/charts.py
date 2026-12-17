"""Static PNG charts for the retrieval experiment. Reads only results/*.json; writes results/charts/*.png.

Colour: strategies use the first three categorical slots of the validated reference palette (the only three that pass
all-pairs CVD checks), always in the same order: BM25 blue, dense orange, hybrid aqua. Aqua and orange are below 3:1
contrast on white, so every bar carries a direct value label (the static-image stand-in for a table view).
Run:  python -E python/charts.py
"""
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "results"
OUT = RESULTS / "charts"
OUT.mkdir(parents=True, exist_ok=True)

STRATEGIES = ["bm25", "dense", "hybrid"]
NAMES = {"bm25": "BM25 (released)", "dense": "Dense (bge-base)", "hybrid": "Hybrid (RRF k=10)"}
COLOR = {"bm25": "#257de0", "dense": "#f47230", "hybrid": "#00b894"}
STAGE_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"]
TEXT, TEXT2, GRID, AXIS = "#191919", "#666666", "#e7e7e7", "#c2c2c2"
UP, DOWN, MID = "#257de0", "#ec4647", "#efefef"

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 10, "text.color": TEXT, "axes.labelcolor": TEXT2,
    "axes.edgecolor": AXIS, "xtick.color": TEXT2, "ytick.color": TEXT2, "axes.spines.top": False,
    "axes.spines.right": False, "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6,
    "axes.axisbelow": True, "figure.facecolor": "white", "axes.facecolor": "white", "savefig.dpi": 160,
})

agg = json.loads((RESULTS / "aggregate-results.json").read_text(encoding="utf-8"))
perf = json.loads((RESULTS / "performance.json").read_text(encoding="utf-8"))
held = agg["bySplit"]["held-out"]
N = agg["denominators"]["held-out"]["answerable"]


def grouped(ax, labels, series, ymax=1.0, fmt="{:.2f}"):
    width = 0.8 / len(series)
    for i, (key, values) in enumerate(series):
        xs = [j + (i - (len(series) - 1) / 2) * width for j in range(len(labels))]
        bars = ax.bar(xs, values, width * 0.92, color=COLOR[key], label=NAMES[key], edgecolor="white", linewidth=1)
        for x, v in zip(xs, values):
            ax.text(x, v + ymax * 0.012, fmt.format(v), ha="center", va="bottom", fontsize=7.5, color=TEXT)
    ax.set_xticks(range(len(labels)), labels)
    ax.set_ylim(0, ymax * 1.08)
    ax.grid(axis="x", visible=False)


def save(fig, name, note):
    fig.text(0.01, 0.005, note, fontsize=7.5, color=TEXT2, ha="left", va="bottom")
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    fig.savefig(OUT / name)
    plt.close(fig)


# 1. Recall@k / Hit@k by strategy (raw ranked list, before evidence assembly).
fig, ax = plt.subplots(figsize=(9, 4.4))
metrics = [("hit1", "Hit@1"), ("hit3", "Hit@3"), ("hit5", "Hit@5"), ("hit8", "Hit@8"), ("recall5", "Recall@5"), ("recall8", "Recall@8")]
grouped(ax, [m[1] for m in metrics], [(s, [held[s]["raw"][m[0]]["value"] for m in metrics]) for s in STRATEGIES])
ax.set_title("Held-out retrieval quality by strategy (ranked candidates)", loc="left", fontsize=12, color=TEXT, pad=26)
ax.set_ylabel("share of questions / evidence groups")
ax.legend(frameon=False, ncol=3, loc="lower left", bbox_to_anchor=(0, 1.0))
save(fig, "01-recall-at-k.png", f"Held-out answerable questions, n={N}. Recall@k is over expected evidence groups. Measured.")

# 2. MRR, nDCG and final-evidence completeness.
fig, ax = plt.subplots(figsize=(9, 4.4))
pairs = [("raw", "mrr8", "MRR@8"), ("raw", "ndcg8", "nDCG@8"), ("final", "groupCoverage", "Final evidence\ngroup coverage"), ("final", "complete", "Final evidence\ncomplete")]
grouped(ax, [p[2] for p in pairs], [(s, [held[s][p[0]][p[1]]["value"] for p in pairs]) for s in STRATEGIES])
ax.set_title("Ranking quality and completeness of the 8-item evidence set", loc="left", fontsize=12, color=TEXT, pad=26)
ax.legend(frameon=False, ncol=3, loc="lower left", bbox_to_anchor=(0, 1.0))
save(fig, "02-mrr-completeness.png", f"Held-out, n={N}. Final evidence = production assembleEvidence (max 8 items, 9,200 chars) applied to each strategy. Measured.")

# 3. Category-level completeness.
cats = [c for c in ["direct", "paraphrase", "identifier", "clause", "multidoc", "ambiguity", "financial"] if c in agg["byCategory"]]
fig, ax = plt.subplots(figsize=(10, 4.6))
labels = [f"{c}\nn={agg['byCategory'][c]['n']}" for c in cats]
grouped(ax, labels, [(s, [agg["byCategory"][c][s]["complete"]["value"] for c in cats]) for s in STRATEGIES])
ax.set_title("Share of held-out questions with complete final evidence, by category", loc="left", fontsize=12, color=TEXT, pad=26)
ax.legend(frameon=False, ncol=3, loc="lower left", bbox_to_anchor=(0, 1.0))
save(fig, "03-category-complete.png", "Held-out answerable questions. 'financial' is a tag overlapping other categories. Small n per category: read as direction, not proof.")

# 4. Latency: p50 stage breakdown (stacked) with p95 end-to-end annotated.
warm = perf["warmLatencyMs"]
stages = [("snapshot", "cache snapshot"), ("bm25Rpc", "BM25 RPC"), ("unitsFetch", "scoped units fetch"),
          ("queryEmbedRoundTrip", "query embedding"), ("denseRank", "dense rank + fusion"), ("assembly", "evidence assembly")]
fig, ax = plt.subplots(figsize=(10, 4.3))
for row, s in enumerate(STRATEGIES):
    left = 0.0
    for k, (key, label) in enumerate(stages):
        v = warm[s].get(key, {}).get("p50", 0.0) + (warm[s].get("fusion", {}).get("p50", 0.0) if key == "denseRank" else 0.0)
        if v <= 0:
            continue
        ax.barh(row, v, left=left, color=STAGE_COLORS[k], edgecolor="white", linewidth=2, label=label if row == 2 or (s == "bm25" and key == "bm25Rpc") else None)
        left += v
    e2e = warm[s]["endToEnd"]
    ax.text(left + 4, row, f"p50 {e2e['p50']:.0f} ms · p95 {e2e['p95']:.0f} ms", va="center", fontsize=8.5, color=TEXT)
ax.set_yticks(range(3), [NAMES[s] for s in STRATEGIES])
ax.invert_yaxis()
ax.set_xlabel("milliseconds (median of each stage, warm)")
ax.set_xlim(0, max(warm[s]["endToEnd"]["p50"] for s in STRATEGIES) * 1.6)
ax.grid(axis="y", visible=False)
handles, labs = ax.get_legend_handles_labels()
seen = dict(zip(labs, handles))
ax.legend([seen[l] for _, l in stages if l in seen], [l for _, l in stages if l in seen], frameon=False, ncol=3, loc="upper left", bbox_to_anchor=(0, -0.2), fontsize=8)
ax.set_title("Warm retrieval latency on this laptop (CPU, loopback PostgreSQL)", loc="left", fontsize=12, color=TEXT)
save(fig, "04-latency.png", f"{perf['environment']['reps']} reps × {perf['environment']['queries']} held-out questions. Excludes network to Supabase and any serverless cold start "
     f"(embedding runtime cold start measured separately: ~{perf['coldStart']['bge-base']['spawnToReadyMs']/1000:.0f} s).")

# 5. Memory and storage: two panels, separate scales (no dual axis).
fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4))
mem = [("BM25: no extra\nruntime", 0.0, COLOR["bm25"]),
       ("bge-small\nembedding process", perf["coldStart"]["bge-small"]["peakRssBytes"] / 2**20, COLOR["dense"]),
       ("bge-base\nembedding process", perf["memory"]["embedder"]["peakRss"] / 2**20, COLOR["dense"])]
a1.bar([m[0] for m in mem], [m[1] for m in mem], color=[m[2] for m in mem], width=0.55)
for i, m in enumerate(mem):
    a1.text(i, m[1] + 12, f"{m[1]:.0f} MiB", ha="center", fontsize=8.5)
a1.set_title("Additional peak memory to serve queries", loc="left", fontsize=11)
a1.set_ylabel("MiB (peak RSS)")
a1.grid(axis="x", visible=False)
st = perf["storage"]
pgv = st["postgres"]
items = [("chunks table\n+ indexes", pgv["chunks"]["totalBytes"]), ("facts table", pgv["facts"]["totalBytes"]),
         ("bge-small\nvectors", st["vectors"][0]["float32Bytes"]), ("bge-base\nvectors", st["vectors"][2]["float32Bytes"])]
a2.bar([i[0] for i in items], [i[1] / 2**20 for i in items], color=[COLOR["bm25"], COLOR["bm25"], COLOR["dense"], COLOR["dense"]], width=0.55)
for i, it in enumerate(items):
    a2.text(i, it[1] / 2**20 + 0.08, f"{it[1] / 2**20:.2f} MiB", ha="center", fontsize=8.5)
a2.set_title("Index storage for this corpus (1,463 units)", loc="left", fontsize=11)
a2.set_ylabel("MiB")
a2.grid(axis="x", visible=False)
save(fig, "05-memory-storage.png", "Blue = what BM25 already uses; orange = what a dense or hybrid strategy adds. Model weights on disk are separate: "
     f"bge-small {st['vectors'][0]['modelWeightBytes']/2**20:.0f} MiB, bge-base {st['vectors'][2]['modelWeightBytes']/2**20:.0f} MiB. Measured.")

# 6. Per-question change in final group coverage vs BM25 (held-out).
pq = agg["perQuestionHeldOut"]
fig, axes = plt.subplots(1, 2, figsize=(11, 4.2), sharey=True)
for ax, s in zip(axes, ["dense", "hybrid"]):
    deltas = sorted(((v[s]["coverage"] - v["bm25"]["coverage"]), q) for q, v in pq.items())
    changed = [(d, q) for d, q in deltas if abs(d) > 1e-9]
    unchanged = len(deltas) - len(changed)
    ax.bar(range(len(changed)), [d for d, _ in changed], color=[UP if d > 0 else DOWN for d, _ in changed], width=0.7)
    ax.set_xticks(range(len(changed)), [q for _, q in changed], rotation=90, fontsize=7.5)
    ax.axhline(0, color=AXIS, linewidth=1)
    up = sum(1 for d, _ in changed if d > 0)
    ax.set_title(f"{NAMES[s]} − BM25:  {up} improved · {len(changed) - up} regressed · {unchanged} unchanged", loc="left", fontsize=10)
    ax.grid(axis="x", visible=False)
axes[0].set_ylabel("change in final evidence group coverage")
save(fig, "06-per-question-change.png", f"Held-out answerable questions, n={N}; only changed questions are drawn. Blue = improved, red = regressed. Measured.")

print("charts:", sorted(p.name for p in OUT.glob("*.png")))
