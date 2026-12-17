import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { WorkspaceAccess } from "@/lib/auth/guards";
import { ANSWER_VERSION, renderedAnswerSchema } from "@/lib/answers/grounding";
import { RETRIEVAL_VERSION, candidateSchema, evidenceSchema, snapshotSchema, MAX_EVIDENCE } from "@/lib/retrieval/evidence";
import { normalizeQuestion, queryTerms, requestedParties, wantsDeadline, wantsIdentifiers } from "@/lib/retrieval/query";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";
import { firstRow, unwrap } from "@/lib/supabase/result";
import type { Ledger } from "@/lib/processing/gemini";
import { messageSchema } from "./types";
import type { ChatDependencies } from "./workflow";

type Workspace = { p_actor: string; p_workspace: string };
type Scope = Workspace & { p_document: string | null };
type Cache = Scope & { p_key: string; p_answer_key: string };
type JsonFunction<Args> = { Args: Args; Returns: Json };
// The generated types can't say that p_document may be null (null means every Ready document), so these
// four replace their generated entries rather than add to them.
type ChatFunctions = "chat_history" | "chat_read_cache" | "chat_retrieve" | "chat_finish";
type ChatDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<Database["public"]["Functions"], ChatFunctions> & {
      chat_history: JsonFunction<Workspace>;
      chat_read_cache: JsonFunction<Cache>;
      chat_retrieve: JsonFunction<Scope & { p_snapshot: Json; p_direct: string[]; p_expanded: string[]; p_exact: string[]; p_roles: string[]; p_temporal: boolean; p_identifiers: boolean }>;
      chat_finish: JsonFunction<Cache & { p_snapshot: Json; p_question: string; p_result: Json; p_cache_evidence: Json; p_cache_answer: Json }>;
    };
  };
};

const cacheSchema = z.strictObject({
  snapshot: snapshotSchema, evidence: z.array(evidenceSchema).max(MAX_EVIDENCE).nullable(), answer: renderedAnswerSchema.nullable(),
});
const hash = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");

export function chatStore(access: WorkspaceAccess) {
  const db = createAdminSupabase() as unknown as SupabaseClient<ChatDatabase>;
  const workspace = { p_actor: access.userId, p_workspace: access.workspace.id };

  const ledger: Ledger = {
    async reserve(model) {
      const row = firstRow(await db.rpc("reserve_chat_call", { ...workspace, p_model: model }));
      return { callId: row.call_id, reason: row.reason, waitSeconds: row.wait_seconds, failures: 0 };
    },
    async finish(call, report) {
      const none = null as unknown as number;
      try {
        const { error } = await db.rpc("finish_model_call", {
          p_call: call, p_outcome: report.outcome, p_ms: report.ms,
          p_status: report.status ?? none, p_tokens_in: report.tokensIn ?? none, p_tokens_out: report.tokensOut ?? none,
          p_retry_seconds: report.retrySeconds ?? none,
        });
        if (error) console.error("chat_model_ledger_completion_failed", { outcome: report.outcome, code: error.code });
      } catch {
        // The reservation already counts. Never retry the provider to fill in a missing ledger outcome.
        console.error("chat_model_ledger_completion_failed", { outcome: report.outcome });
      }
    },
  };
  return {
    ledger,
    async history() {
      const rows = z.array(messageSchema.extend({ result: z.unknown() })).max(20)
        .parse(unwrap(await db.rpc("chat_history", workspace)));
      return rows.map(({ result, ...message }) => ({
        ...message,
        result: typeof result === "object" && result !== null && "answerVersion" in result && result.answerVersion === ANSWER_VERSION
          ? messageSchema.shape.result.safeParse(result).data ?? null : null,
      }));
    },
    forQuestion(question: string, documentId: string | null, model: string): Omit<ChatDependencies, "generate"> {
      const scope = { ...workspace, p_document: documentId };
      // The RPC hashes the full authorized document/generation scope and the current index version into this key.
      const key = hash([access.firm.id, access.workspace.id, documentId, normalizeQuestion(question), RETRIEVAL_VERSION]);
      const cache = { ...scope, p_key: key, p_answer_key: hash([key, model, ANSWER_VERSION]) };
      return {
        async open() {
          return cacheSchema.parse(unwrap(await db.rpc("chat_read_cache", cache)));
        },
        async retrieve(snapshot) {
          const { direct, expanded, exact } = queryTerms(question);
          const rows = unwrap(await db.rpc("chat_retrieve", {
            ...scope, p_snapshot: snapshot, p_direct: direct, p_expanded: expanded, p_exact: exact, p_roles: requestedParties(question).roles,
            p_temporal: wantsDeadline(question), p_identifiers: wantsIdentifiers(question),
          }));
          return rows === null ? null : z.array(candidateSchema).max(44).parse(rows);
        },
        async finish(snapshot, result, evidence, answer) {
          const row = unwrap(await db.rpc("chat_finish", {
            ...cache, p_snapshot: snapshot, p_question: question, p_result: result, p_cache_evidence: evidence, p_cache_answer: answer,
          }));
          return row === null ? null : messageSchema.parse(row);
        },
      };
    },
  };
}
