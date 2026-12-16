import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import { isRunner } from "../authorize";

/** TEMPORARY smoke test: records that the scheduler reached this function. */
export async function POST(request: Request) {
  if (!isRunner(request)) return new Response(null, { status: 401 });
  const { invocation } = (await request.json()) as { invocation: string };
  const db = createClient(publicEnv().supabaseUrl, serverEnv().SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const instance = randomUUID();
  // Awaited before responding: work left running after a response can be frozen or lost.
  const { error } = await db.rpc("smoke_record", { p_invocation: invocation, p_instance: instance, p_region: process.env.VERCEL_REGION ?? "local" });
  return Response.json({ invocation, instance, recorded: !error }, { status: error ? 500 : 200 });
}
