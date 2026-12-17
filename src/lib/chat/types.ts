import { z } from "zod";
import { renderedAnswerSchema } from "@/lib/answers/grounding";
import { coverageSchema, evidenceSchema, MAX_EVIDENCE, MAX_QUESTION } from "@/lib/retrieval/evidence";

export const unavailableSchema = z.enum(["timeout", "rate_limit", "quota", "busy", "provider", "invalid_response", "unverified"]);
export const resultSchema = coverageSchema.extend({
  status: z.enum(["answered", "partial", "conflict", "not_found", "incomplete", "unavailable"]),
  answerVersion: z.string(),
  answer: renderedAnswerSchema.nullable(),
  evidence: z.array(evidenceSchema).max(MAX_EVIDENCE),
  unavailable: unavailableSchema.nullable(),
  retrieval: z.enum(["fresh", "reused"]),
  generation: z.enum(["fresh", "reused", "skipped", "deterministic"]),
  elapsedMs: z.number().int().nonnegative(),
});
export type ChatResult = z.infer<typeof resultSchema>;

export const messageSchema = z.strictObject({
  id: z.uuid(), question: z.string().max(MAX_QUESTION), documentId: z.uuid().nullable(),
  createdAt: z.string(), result: resultSchema.nullable(),
});
export type ChatMessage = z.infer<typeof messageSchema>;
