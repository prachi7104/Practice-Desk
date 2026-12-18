import { z } from "zod";

export const RETRIEVAL_VERSION = "bm25-6";
export const MAX_EVIDENCE = 8;
export const MAX_QUESTION = 500;

export const factSchema = z.strictObject({
  kind: z.enum(["party", "identifier", "reference", "date", "amount"]),
  role: z.string(), name: z.string().nullable(), value: z.string(), review: z.boolean(),
});

const line = z.number().int().positive().nullable();
const fraction = z.number().min(0).max(1);
export const candidateSchema = z.strictObject({
  id: z.string().max(100), documentId: z.uuid(), filename: z.string().max(200),
  generation: z.number().int().positive(), page: z.number().int().positive(),
  lineStart: line, lineEnd: line, box: z.tuple([fraction, fraction, fraction, fraction]).nullable(),
  approx: z.boolean(), kind: z.enum(["text", "clause", "rows", "annotation", "fact"]),
  section: z.string().nullable(), text: z.string().max(1100), context: z.string().max(480).nullable(),
  contextSource: z.strictObject({ page: z.number().int().positive(), lineStart: line, lineEnd: line }).nullable().optional(),
  fact: factSchema.nullable(), score: z.number(), bridge: z.boolean(),
});
export type Candidate = z.infer<typeof candidateSchema>;
export const evidenceSchema = candidateSchema.omit({ score: true, bridge: true });
export type Evidence = z.infer<typeof evidenceSchema>;

export const coverageSchema = z.strictObject({
  ready: z.number().int().nonnegative(), processing: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export const snapshotSchema = coverageSchema.extend({ version: z.string(), scope: z.string() });
export type Snapshot = z.infer<typeof snapshotSchema>;

export const questionSchema = z.strictObject({
  question: z.string().trim().min(1).max(MAX_QUESTION).refine((value) => /[\p{L}\p{N}]/u.test(value) && !value.includes("\0")),
  documentId: z.uuid().optional(),
});
