import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, fromDatabase } from "@/lib/http/errors";
import { assertSameOrigin, json, readJson } from "@/lib/http/route";

const post = (body: string, headers: Record<string, string> = { "content-type": "application/json" }) =>
  new Request("https://desk.test/api", { method: "POST", body, headers });

describe("fromDatabase", () => {
  it.each([["PD403", 403], ["PD404", 404], ["PD409", 409], ["PD410", 410], ["23505", 409], ["23514", 400]])("maps %s to %i", (code, status) => {
    expect(fromDatabase({ code, message: "x" }).status).toBe(status);
  });

  it("hides the text of unexpected database errors", () => {
    const error = fromDatabase({ code: "42P01", message: 'relation "public.secret" does not exist' });
    expect(error).toMatchObject({ status: 500, code: "internal" });
    expect(error.message).not.toContain("secret");
  });
});

describe("assertSameOrigin", () => {
  const check = (headers: Record<string, string>) => () => assertSameOrigin(new Request("https://desk.test/api", { headers }));

  it("accepts the app's own origin", () => {
    expect(check({ origin: "https://desk.test", host: "desk.test" })).not.toThrow();
  });

  it.each([
    ["another site", { origin: "https://evil.test", host: "desk.test" }],
    ["a missing origin", { host: "desk.test" }],
    ["an opaque origin", { origin: "null", host: "desk.test" }],
    ["a lookalike host", { origin: "https://desk.test.evil.test", host: "desk.test" }],
  ])("refuses %s", (_name, headers) => {
    expect(check(headers as Record<string, string>)).toThrow(AppError);
  });
});

describe("readJson", () => {
  const schema = z.strictObject({ name: z.string() });

  it("returns a valid body", async () => {
    expect(await readJson(post('{"name":"A"}'), schema)).toEqual({ name: "A" });
  });

  it.each([
    ["malformed JSON", post("{"), 400],
    ["an unexpected field", post('{"name":"A","userId":"someone-else"}'), 400],
    ["a form post", post("name=A", { "content-type": "application/x-www-form-urlencoded" }), 415],
    ["an oversized body", post(JSON.stringify({ name: "x".repeat(17_000) })), 413],
  ])("refuses %s", async (_name, request, status) => {
    await expect(readJson(request, schema)).rejects.toMatchObject({ status });
  });
});

it("marks every API response as uncacheable", () => {
  expect(json({}).headers.get("cache-control")).toBe("private, no-store");
});
