import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env.server";

const WINDOW_SECONDS = 300;

export const signRun = (time: string, secret: string) => createHmac("sha256", secret).update(`run:${time}`).digest("hex");

/**
 * Checks the signature the database adds in private.dispatch_worker. A captured request works for five
 * minutes at most, and can only start a worker that finds nothing new to do.
 */
export function isFromScheduler(headers: Headers, now = Date.now(), secret = serverEnv().JOB_RUNNER_SECRET) {
  const time = headers.get("x-worker-time") ?? "";
  const signature = headers.get("x-worker-signature") ?? "";
  if (!secret || !/^\d{10}$/.test(time) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now / 1000 - Number(time)) > WINDOW_SECONDS) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(signRun(time, secret), "hex"));
}
