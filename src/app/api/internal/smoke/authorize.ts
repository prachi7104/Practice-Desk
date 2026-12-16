import { createHash, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env.server";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** TEMPORARY smoke test. Constant-time check of the scheduler's bearer secret. */
export const isRunner = (request: Request) =>
  timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${serverEnv().JOB_RUNNER_SECRET}`));
