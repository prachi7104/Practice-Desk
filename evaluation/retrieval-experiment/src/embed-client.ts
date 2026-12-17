// Talks to `python/embed.py serve` over JSON lines: the query-embedding path used for security and latency runs.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { EXPERIMENT } from "./paths";

export class Embedder {
  private child: ChildProcessWithoutNullStreams;
  private pending: ((line: string) => void)[] = [];
  ready: Promise<{ initMs: number; rss: number; spawnToReadyMs: number }>;

  constructor(model: string) {
    const started = performance.now();
    this.child = spawn(process.env.PYTHON ?? "python", ["-E", path.join(EXPERIMENT, "python/embed.py"), "serve", "--model", model],
      { cwd: EXPERIMENT, stdio: ["pipe", "pipe", "pipe"] });
    this.child.stderr.on("data", () => undefined);
    const lines = createInterface({ input: this.child.stdout });
    let resolveReady!: (v: { initMs: number; rss: number; spawnToReadyMs: number }) => void;
    this.ready = new Promise((r) => { resolveReady = r; });
    let first = true;
    lines.on("line", (line) => {
      if (first) {
        first = false;
        const msg = JSON.parse(line);
        resolveReady({ initMs: msg.initMs, rss: msg.rss, spawnToReadyMs: performance.now() - started });
        return;
      }
      this.pending.shift()?.(line);
    });
  }

  private ask(payload: unknown): Promise<string> {
    return new Promise((resolve) => {
      this.pending.push(resolve);
      this.child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }

  async embed(q: string) {
    const msg = JSON.parse(await this.ask({ q })) as { v: number[]; ms: number };
    return { vector: Float32Array.from(msg.v), modelMs: msg.ms };
  }

  async stats() {
    return JSON.parse(await this.ask({ stats: true })) as { peakRss: number; rss: number };
  }

  get pid() { return this.child.pid; }
  close() { this.child.stdin.end(); this.child.kill(); }
}
