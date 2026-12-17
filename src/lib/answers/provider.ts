import "server-only";
import { z } from "zod";
import { serverEnv } from "@/lib/env.server";
import { quotaDetails, secondsToProviderMidnight, type Ledger } from "@/lib/processing/gemini";
import type { ChatDependencies } from "@/lib/chat/workflow";
import { answerJsonSchema, generatedSchema } from "./grounding";
import { answerInput, instructions } from "./prompt";

type Result = Awaited<ReturnType<ChatDependencies["generate"]>>;
type Failure = Extract<Result, { unavailable: unknown }>["unavailable"];
const responseSchema = z.object({
  candidates: z.array(z.object({
    finishReason: z.string(),
    content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })) }).optional(),
  })).default([]),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z.object({ promptTokenCount: z.number().optional(), candidatesTokenCount: z.number().optional() }).optional(),
});

function reservationFailure(reason: string | null): Failure {
  if (reason === "model_quota" || reason === "firm_quota" || reason === "user_quota") return "quota";
  return "busy";
}

// Gemini gets the structural schema. Zod applies the full local constraints after Gemini responds.
function geminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(geminiSchema);
  if (!node || typeof node !== "object") return node;
  const supported = Object.entries(node).filter(([key]) => !["$schema", "additionalProperties", "pattern", "minLength", "maxLength"].includes(key));
  return Object.fromEntries(supported.map(([key, value]) => [key, geminiSchema(value)]));
}

/** The Phase 3 Gemini client reads images. This text adapter uses its configuration, 429 handling and ledger. */
export function answerProvider(ledger: Ledger, send: typeof fetch = fetch): { model: string; generate: ChatDependencies["generate"] } {
  const { GEMINI_MODEL: model, GEMINI_API_KEY: key } = serverEnv();
  const schema = geminiSchema(answerJsonSchema);
  return {
    model,
    async generate(question, evidence) {
      if (!key) return { unavailable: "provider" };
      const { callId, reason } = await ledger.reserve(model, 0);
      if (!callId) return { unavailable: reservationFailure(reason) };

      const started = Date.now();
      const report = (outcome: string, fields: Partial<Parameters<Ledger["finish"]>[1]> = {}) =>
        ledger.finish(callId, { outcome, ms: Date.now() - started, ...fields });
      let response: Response;
      let body: unknown;
      const signal = AbortSignal.timeout(20_000);
      try {
        response = await send(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST", signal,
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: instructions }] },
            contents: [{ role: "user", parts: [{ text: answerInput(question, evidence) }] }],
            generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0, maxOutputTokens: 4096 },
          }),
        });
        body = await response.json().catch((error: unknown) => {
          if (signal.aborted || !(error instanceof SyntaxError)) throw error;
          return null;
        });
      } catch (error) {
        const timeout = signal.aborted || (error as Error).name === "TimeoutError";
        await report(timeout ? "timeout" : "unreachable");
        return { unavailable: timeout ? "timeout" : "provider" };
      }
      const { status } = response;
      if (status === 429) {
        const { perDay, seconds } = quotaDetails(body);
        await report("rate_limited", { status, retrySeconds: perDay ? secondsToProviderMidnight() : seconds ?? 60 });
        return { unavailable: perDay ? "quota" : "rate_limit" };
      }
      if (!response.ok) {
        await report(status >= 500 ? "unavailable" : "refused", { status, ...(status < 500 && { retrySeconds: 600 }) });
        return { unavailable: "provider" };
      }
      const envelope = responseSchema.safeParse(body).data;
      const usage = { status, tokensIn: envelope?.usageMetadata?.promptTokenCount, tokensOut: envelope?.usageMetadata?.candidatesTokenCount };
      const candidate = envelope?.candidates[0];
      if (envelope?.promptFeedback?.blockReason || (candidate && !["STOP", "MAX_TOKENS"].includes(candidate.finishReason))) {
        await report("blocked", usage);
        return { unavailable: "invalid_response" };
      }
      if (candidate?.finishReason !== "STOP") {
        await report("bad_response", usage);
        return { unavailable: "invalid_response" };
      }
      try {
        const text = candidate.content?.parts.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
        const value = generatedSchema.parse(JSON.parse(text));
        await report("schema_valid", usage);
        return { value };
      } catch (error) {
        if (!(error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
        await report("bad_response", usage);
        return { unavailable: "invalid_response" };
      }
    },
  };
}
