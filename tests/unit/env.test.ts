import { afterEach, expect, it, vi } from "vitest";
import { serverEnv } from "@/lib/env.server";

const secret = "sb_secret_" + "x".repeat(30);
afterEach(() => vi.unstubAllEnvs());

it("treats a blank optional model key as not configured, so the server starts without a model", () => {
  vi.stubEnv("SUPABASE_SECRET_KEY", secret);
  vi.stubEnv("GEMINI_API_KEY", "");
  vi.stubEnv("GEMINI_MODEL", "  ");
  vi.stubEnv("JOB_RUNNER_SECRET", "");
  expect(serverEnv()).toMatchObject({ GEMINI_API_KEY: undefined, JOB_RUNNER_SECRET: undefined, GEMINI_MODEL: "gemini-3.5-flash-lite" });
});

it("still refuses a configured key that is malformed, and names it without showing its value", () => {
  vi.stubEnv("SUPABASE_SECRET_KEY", secret);
  vi.stubEnv("GEMINI_API_KEY", "short-key");
  expect(() => serverEnv()).toThrow(/GEMINI_API_KEY/);
  try { serverEnv(); } catch (error) { expect(String(error)).not.toContain("short-key"); }
});

it("keeps a valid configured key", () => {
  vi.stubEnv("SUPABASE_SECRET_KEY", secret);
  vi.stubEnv("GEMINI_API_KEY", "  " + "k".repeat(24) + "  ");
  expect(serverEnv().GEMINI_API_KEY).toBe("k".repeat(24));
});
