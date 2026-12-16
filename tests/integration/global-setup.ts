import { spawn } from "node:child_process";
import { loadEnv } from "vite";

/** Starts the production build, unless APP_URL points at a running deployment. */
export default async function setup() {
  Object.assign(process.env, { ...loadEnv("test", process.cwd(), ""), ...process.env });
  if (process.env.APP_URL) return;

  const port = "3100";
  process.env.APP_URL = `http://localhost:${port}`;
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", port], { stdio: ["ignore", "ignore", "inherit"] });
  for (let attempt = 0; ; attempt += 1) {
    const ok = await fetch(`${process.env.APP_URL}/api/health`).then((response) => response.ok, () => false);
    if (ok) break;
    if (attempt > 60 || server.exitCode !== null) {
      server.kill();
      throw new Error("The app did not start. Run `npm run build` first, and check .env.local.");
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return () => void server.kill();
}
