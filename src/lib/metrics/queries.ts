import "server-only";
import { z } from "zod";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { unwrap } from "@/lib/supabase/result";

// `actor` must come from requireUser(). practice_metrics checks that the actor is an owner or admin of the practice
// itself, so a guard that let the wrong person through would still get PD403 or PD404 from the database.

const count = z.number().int().nonnegative();
const seconds = z.number().nonnegative().nullable();
export const practiceMetricsSchema = z.strictObject({
  generatedAt: z.string(),
  documents: z.strictObject({
    queued: count, processing: count, ready: count, failed: count, waitingToRetry: count, oldestQueuedSeconds: seconds,
    failedByStage: z.strictObject({ extraction: count, validation: count, indexing: count }),
  }),
  last24h: z.strictObject({
    readied: count, failed: count, neededRetry: count,
    medianUploadToReadySeconds: seconds, slowestUploadToReadySeconds: seconds, medianProcessingSeconds: seconds,
  }),
  modelCalls: z.strictObject({
    today: count, todayLimit: count, last24h: count, forDocuments: count, forQuestions: count, unsuccessful: count, medianMs: seconds,
  }),
  questions: z.strictObject({
    asked: count, evidenceReused: count, answerReused: count, answeredWithoutModel: count, modelAnswers: count,
    medianMs: seconds, p90Ms: seconds,
  }),
});
export type PracticeMetrics = z.infer<typeof practiceMetricsSchema>;

export const getPracticeMetrics = async (actor: string, firmId: string): Promise<PracticeMetrics> =>
  practiceMetricsSchema.parse(unwrap(await createAdminSupabase().rpc("practice_metrics", { p_actor: actor, p_firm: firmId })));
