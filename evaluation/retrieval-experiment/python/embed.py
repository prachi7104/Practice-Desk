"""Local, offline embedding for the retrieval experiment (sentence-transformers on CPU; no network, no paid API).

  python -E python/embed.py corpus  --model bge-small [--input mirror|section]
  python -E python/embed.py queries --model bge-small --questions .work/all-questions.json
  python -E python/embed.py serve   --model bge-small        # JSON lines on stdin/stdout, for latency runs

HF_HUB_OFFLINE=1 is forced: models must already be in the local Hugging Face cache.
"""
import argparse
import json
import os
import sys
import threading
import time
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import numpy as np  # noqa: E402
import psutil  # noqa: E402

WORK = Path(__file__).resolve().parent.parent / ".work"
MODELS = {
    # key: (hub id, query prefix, passage prefix)
    "bge-small": ("BAAI/bge-small-en-v1.5", "Represent this sentence for searching relevant passages: ", ""),
    "bge-base": ("BAAI/bge-base-en-v1.5", "Represent this sentence for searching relevant passages: ", ""),
    "e5-small": ("intfloat/e5-small-v2", "query: ", "passage: "),
}


def revision(hub_id):
    ref = Path.home() / ".cache/huggingface/hub" / f"models--{hub_id.replace('/', '--')}" / "refs/main"
    return ref.read_text().strip() if ref.exists() else None


def model_size(hub_id):
    snap = Path.home() / ".cache/huggingface/hub" / f"models--{hub_id.replace('/', '--')}" / "blobs"
    return sum(f.stat().st_size for f in snap.iterdir()) if snap.exists() else None


class Peak:
    """Samples resident memory every 20 ms (also reads Windows' peak working set when available)."""
    def __init__(self):
        self.proc, self.peak, self.stop = psutil.Process(), 0, False
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while not self.stop:
            self.peak = max(self.peak, self.proc.memory_info().rss)
            time.sleep(0.02)

    def value(self):
        info = self.proc.memory_info()
        return max(self.peak, getattr(info, "peak_wset", 0) or 0, info.rss)


def load(key):
    from sentence_transformers import SentenceTransformer
    import torch
    torch.set_num_threads(max(1, (os.cpu_count() or 2) // 2))
    hub_id = MODELS[key][0]
    started = time.perf_counter()
    model = SentenceTransformer(hub_id, device="cpu")
    model.max_seq_length = 512
    return model, (time.perf_counter() - started) * 1000


def unit_text(unit, variant):
    text = unit["searchText"]
    if variant == "section" and unit.get("section"):
        text = unit["section"] + "\n" + text
    return text


def corpus(args):
    peak = Peak()
    rss0 = psutil.Process().memory_info().rss
    model, init_ms = load(args.model)
    hub_id, _, prefix = MODELS[args.model]
    data = json.loads((WORK / "corpus.json").read_text(encoding="utf-8"))
    items = [(u["id"], unit_text(u, args.input)) for u in data["units"]] + [(s["id"], s["searchText"]) for s in data["shadow"]]
    ids, texts = [i for i, _ in items], [prefix + t for _, t in items]
    tokens = [len(model.tokenizer(t, add_special_tokens=True)["input_ids"]) for t in texts]
    cpu0 = psutil.Process().cpu_times()
    started = time.perf_counter()
    vectors = model.encode(texts, batch_size=args.batch, normalize_embeddings=True, convert_to_numpy=True, show_progress_bar=False)
    embed_ms = (time.perf_counter() - started) * 1000
    cpu1 = psutil.Process().cpu_times()
    out = WORK / "vectors"
    out.mkdir(parents=True, exist_ok=True)
    name = f"{args.model}.{args.input}"
    vectors.astype(np.float32).tofile(out / f"{name}.f32")
    (out / f"{name}.ids.json").write_text(json.dumps(ids))
    import sentence_transformers, torch, transformers
    meta = {
        "model": args.model, "hubId": hub_id, "revision": revision(hub_id), "downloadBytes": model_size(hub_id),
        "dimensions": int(vectors.shape[1]), "input": args.input, "queryPrefix": MODELS[args.model][1], "passagePrefix": prefix,
        "normalization": "L2 (normalize_embeddings=True); similarity = dot product = cosine", "maxSeqLength": 512,
        "batchSize": args.batch, "vectors": int(vectors.shape[0]), "vectorBytes": int(vectors.astype(np.float32).nbytes),
        "initMs": round(init_ms, 1), "embedMs": round(embed_ms, 1), "unitsPerSecond": round(len(texts) / (embed_ms / 1000), 1),
        "cpuSeconds": round((cpu1.user - cpu0.user) + (cpu1.system - cpu0.system), 1), "logicalCpus": psutil.cpu_count(),
        "torchThreads": torch.get_num_threads(), "peakRssBytes": peak.value(), "baselineRssBytes": rss0,
        "tokens": {"max": max(tokens), "mean": round(sum(tokens) / len(tokens), 1), "over512": sum(t > 512 for t in tokens),
                   "over256": sum(t > 256 for t in tokens)},
        "versions": {"sentence_transformers": sentence_transformers.__version__, "torch": torch.__version__,
                     "transformers": transformers.__version__, "numpy": np.__version__, "python": sys.version.split()[0]},
        "corpusHash": data["corpusHash"],
    }
    peak.stop = True
    (out / f"{name}.meta.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps({k: meta[k] for k in ["model", "input", "vectors", "dimensions", "initMs", "embedMs", "peakRssBytes", "tokens"]}))


def queries(args):
    model, _ = load(args.model)
    prefix = MODELS[args.model][1]
    questions = json.loads(Path(args.questions).read_text(encoding="utf-8"))
    vectors = model.encode([prefix + q for q in questions], batch_size=16, normalize_embeddings=True, convert_to_numpy=True)
    out = WORK / "vectors" / f"{args.model}.queries.json"
    out.write_text(json.dumps({q: [round(float(x), 7) for x in v] for q, v in zip(questions, vectors)}))
    print(f"{len(questions)} query vectors -> {out}")


def serve(args):
    peak = Peak()
    model, init_ms = load(args.model)
    prefix = MODELS[args.model][1]
    model.encode([prefix + "warm up"], normalize_embeddings=True)  # first call allocates; reported separately
    sys.stdout.write(json.dumps({"ready": True, "initMs": init_ms, "rss": psutil.Process().memory_info().rss}) + "\n")
    sys.stdout.flush()
    for line in sys.stdin:
        request = json.loads(line)
        if request.get("stats"):
            sys.stdout.write(json.dumps({"peakRss": peak.value(), "rss": psutil.Process().memory_info().rss}) + "\n")
            sys.stdout.flush()
            continue
        started = time.perf_counter()
        vector = model.encode([prefix + request["q"]], normalize_embeddings=True, convert_to_numpy=True)[0]
        ms = (time.perf_counter() - started) * 1000
        sys.stdout.write(json.dumps({"v": vector.astype(float).round(7).tolist(), "ms": ms}) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["corpus", "queries", "serve"])
    parser.add_argument("--model", choices=sorted(MODELS), required=True)
    parser.add_argument("--input", choices=["mirror", "section"], default="mirror")
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--questions")
    args = parser.parse_args()
    {"corpus": corpus, "queries": queries, "serve": serve}[args.mode](args)
