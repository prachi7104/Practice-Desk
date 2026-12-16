import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { z } from "zod";
import { AppError } from "./errors";

const MAX_BODY_BYTES = 16 * 1024;

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

/** Wraps a handler with consistent errors. Unexpected failures are logged by id, without input. */
export function route<P = Record<string, never>>(handler: (request: NextRequest, params: P) => Promise<Response>) {
  return async (request: NextRequest, context: { params: Promise<P> }) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") assertSameOrigin(request);
      return await handler(request, await context.params);
    } catch (error) {
      const requestId = randomUUID();
      const known = error instanceof AppError ? error : new AppError(500, "internal", "Something went wrong. Try again.");
      if (known.status >= 500) {
        console.error(JSON.stringify({ level: "error", requestId, route: request.nextUrl.pathname, name: (error as Error)?.name }));
      }
      return json({ error: { code: known.code, message: known.message, requestId } }, known.status);
    }
  };
}

/** Browsers always send Origin on cross-site writes, so a mismatch or absence is refused. */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) {
    throw new AppError(403, "bad_origin", "This request did not come from Practice Desk.");
  }
}

/** Use strict schemas, so unexpected fields such as userId or role are refused, not ignored. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new AppError(415, "unsupported_media_type", "Send JSON.");
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new AppError(413, "too_large", "That request is too large.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AppError(400, "invalid_json", "That request was not valid JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError(400, "invalid_request", "Check the details and try again.");
  return parsed.data;
}
