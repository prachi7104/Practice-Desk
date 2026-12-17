import "server-only";
import { z } from "zod";
import { serverEnv } from "@/lib/env.server";
import { OutOfTimeError, ProcessingError } from "./contract";
import { ANSWER_JSON_SCHEMA, PROMPT, readAnswer, type Answer } from "./vision";

/** A page usually takes 3 to 6 seconds. A call is not started unless it could take this long and still be saved. */
export const MODEL_TIMEOUT_MS = 40_000;
const SAVE_MS = 3_000;

type Reservation = { callId: string | null; reason: string | null; waitSeconds: number | null; failures: number };
type Report = { outcome: string; status?: number; tokensIn?: number; tokensOut?: number; ms: number; retrySeconds?: number };
/** The database counts calls before they are made. See reserve_model_call. */
export type Ledger = {
  reserve(model: string, page: number): Promise<Reservation>;
  finish(callId: string, report: Report): Promise<void>;
};
/** Reads one picture of a page, or part of one. */
export type Look = (jpeg: Buffer, page: number, until: number) => Promise<Answer>;

const responseSchema = z.object({
  candidates: z.array(z.object({
    finishReason: z.string().optional(),
    content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })).default([]) }).optional(),
  })).default([]),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z.object({ promptTokenCount: z.number().optional(), candidatesTokenCount: z.number().optional() }).optional(),
});
const errorSchema = z.object({ error: z.object({ details: z.array(z.looseObject({})).default([]) }) });

/** Sends pictures to Gemini. One call, one answer: waiting and trying again belong to the job queue. */
export function createGemini(ledger: Ledger, send: typeof fetch = fetch): { name: string; look: Look } {
  const { GEMINI_MODEL: model, GEMINI_API_KEY: key } = serverEnv();
  return {
    name: model,
    async look(jpeg, page, until) {
      if (!key) throw new ProcessingError("permanent", "model_not_configured", { page });
      if (until - Date.now() < MODEL_TIMEOUT_MS + SAVE_MS) throw new OutOfTimeError();
      const { callId, reason, waitSeconds, failures } = await ledger.reserve(model, page);
      if (!callId) throw new ProcessingError(reason === "model_gave_up" ? "permanent" : "deferred", reason!, { page, ...(waitSeconds && { waitSeconds }) });

      const started = Date.now();
      const report = (outcome: string, rest: Partial<Report> = {}) => ledger.finish(callId, { outcome, ms: Date.now() - started, ...rest });
      const waitLonger = Math.min(60 * 2 ** failures, 3600); // each failure in a row for this file doubles the wait
      let response: Response;
      let body: unknown;
      try {
        response = await send(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: jpeg.toString("base64") } }, { text: PROMPT }] }],
            generationConfig: { responseMimeType: "application/json", responseJsonSchema: ANSWER_JSON_SCHEMA, maxOutputTokens: 16_384 },
          }),
        });
        body = await response.json().catch((error) => { if ((error as Error).name === "TimeoutError") throw error; return null; });
      } catch (error) {
        await report((error as Error).name === "TimeoutError" ? "timeout" : "unreachable");
        throw new ProcessingError("deferred", "model_busy", { page, waitSeconds: waitLonger });
      }

      const { status } = response;
      if (status === 429) {
        const { perDay, seconds } = quotaDetails(body);
        const retrySeconds = perDay ? secondsToProviderMidnight() : seconds ?? 60;
        await report("rate_limited", { status, retrySeconds });
        throw new ProcessingError("deferred", perDay ? "model_quota" : "model_busy", { page, waitSeconds: Math.max(retrySeconds, perDay ? 0 : waitLonger) });
      }
      if (status >= 500) {
        await report("unavailable", { status });
        throw new ProcessingError("deferred", "model_busy", { page, waitSeconds: waitLonger });
      }
      if (!response.ok) {
        // A wrong key, model name or request. Other files would fail alike, so nobody calls for ten minutes.
        await report("refused", { status, retrySeconds: 600 });
        throw new ProcessingError("permanent", "model_not_configured", { page });
      }

      const parsed = responseSchema.safeParse(body);
      const candidate = parsed.data?.candidates[0];
      const usage = { status, tokensIn: parsed.data?.usageMetadata?.promptTokenCount, tokensOut: parsed.data?.usageMetadata?.candidatesTokenCount };
      const finish = candidate?.finishReason ?? parsed.data?.promptFeedback?.blockReason;
      if (parsed.success && finish && !["STOP", "MAX_TOKENS", "OTHER", "FINISH_REASON_UNSPECIFIED"].includes(finish)) {
        await report("blocked", usage);
        throw new ProcessingError("permanent", "model_refused", { page });
      }
      try {
        const text = candidate?.content?.parts.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
        const answer = readAnswer(JSON.parse(text));
        await report("ok", usage);
        return answer;
      } catch (error) {
        if (!(error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
        await report("bad_response", usage);
        throw new ProcessingError("transient", "model_bad_response", { page });
      }
    },
  };
}

/** Google says which quota ran out, and sometimes how long to wait. Shared with anything else that calls Gemini. */
export function quotaDetails(body: unknown) {
  const details = errorSchema.safeParse(body).data?.error.details ?? [];
  const text = JSON.stringify(details);
  const delay = /"retryDelay":"(\d+(?:\.\d+)?)s"/.exec(text)?.[1];
  return { perDay: /PerDay/i.test(text), seconds: delay ? Math.ceil(Number(delay)) + 1 : undefined };
}

/** The provider's day starts at midnight Pacific time. */
export function secondsToProviderMidnight(now = new Date()) {
  const [hours, minutes, seconds] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .format(now).split(":").map(Number);
  return 86_400 - (hours! * 3600 + minutes! * 60 + seconds!) + 60;
}
