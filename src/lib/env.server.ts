import "server-only";
import { z } from "zod";

const schema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20),
  // Signs the scheduler's calls. Without it the worker endpoint refuses everyone.
  JOB_RUNNER_SECRET: z.string().min(32).optional(),
});

/** Server secrets, checked on first use so builds do not need them. Reports names, never values. */
export function serverEnv() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Missing or invalid server environment: ${names} (see .env.example)`);
  }
  return parsed.data;
}
