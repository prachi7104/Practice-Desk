import "server-only";
import { z } from "zod";

// An optional setting left empty in .env (`GEMINI_API_KEY=`) means "not configured", not "invalid".
const blankIsUnset = <T extends z.ZodType>(type: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), type);

const schema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20),
  // Signs the scheduler's calls. Without it the worker endpoint refuses everyone.
  JOB_RUNNER_SECRET: blankIsUnset(z.string().min(32).optional()),
  // Reads scans and photos. Without it, files that need a model fail and say why; the rest still work.
  GEMINI_API_KEY: blankIsUnset(z.string().trim().min(20).optional()),
  GEMINI_MODEL: blankIsUnset(z.string().regex(/^[a-z0-9.-]{3,60}$/).default("gemini-3.5-flash-lite")),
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
