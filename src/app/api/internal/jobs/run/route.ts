import { after } from "next/server";
import { runWorker } from "@/lib/processing/worker";
import { isFromScheduler } from "@/lib/processing/scheduler-signature";

export const runtime = "nodejs";
export const maxDuration = 170; // see worker.ts

/** Called once a minute by the database when work is due. Answers at once, then works. */
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!isFromScheduler(request.headers)) return Response.json({ error: { code: "unauthenticated" } }, { status: 401, headers });
  after(() => runWorker());
  return Response.json({ accepted: true }, { status: 202, headers });
}
