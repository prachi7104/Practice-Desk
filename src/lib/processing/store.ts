import "server-only";
import type { Json } from "@/lib/supabase/database.types";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { BUCKET } from "@/lib/uploads/service";
import type { Fact } from "@/lib/extraction/facts";
import type { Extraction } from "@/lib/extraction/schema";
import { LeaseLostError, PAGE_VERSION, ProcessingError, type ExtractedPage, type FailureKind, type Passage, type StoredPage } from "./contract";
import type { Ledger } from "./gemini";

export type Job = {
  id: string; lease: string; documentId: string; path: string; mediaType: string; sha256: string;
  attempt: number; maxPages: number; pagesSaved: number[];
};
type Held = Pick<Job, "id" | "lease">;
type Result<T> = { data: T | null; error: { code?: string; message?: string } | null };

function check<T>({ data, error }: Result<T>): T {
  if (!error) return data as T;
  if (error.message === "lease_lost") throw new LeaseLostError();
  // The limits on how much one file, practice or the whole app may store.
  if (error.code === "PD413") throw new ProcessingError("permanent", error.message ?? "output_too_large");
  if (error.code === "PD409") throw new ProcessingError("transient", "incomplete_output");
  throw new ProcessingError("transient", "database_unavailable");
}

/** The worker's only way to the database. Each write names its lease, and the database checks it. */
export function createStore() {
  const db = createAdminSupabase();
  const files = createAdminSupabase(30_000).storage.from(BUCKET);
  const held = ({ id, lease }: Held) => ({ p_job: id, p_lease: lease });
  return {
    async claim(): Promise<Job | null> {
      const [row] = check(await db.rpc("claim_job", { p_page_version: PAGE_VERSION }));
      return row ? {
        id: row.job_id, lease: row.lease, documentId: row.document_id, path: row.path, mediaType: row.media_type,
        sha256: row.sha256_hex, attempt: row.attempt, maxPages: row.max_pages, pagesSaved: row.pages_saved,
      } : null;
    },
    async readFile(path: string) {
      const { data, error } = await files.download(path);
      if (error) throw new ProcessingError("transient", "source_unavailable");
      return new Uint8Array(await data.arrayBuffer());
    },
    renew: async (job: Held) => void check(await db.rpc("renew_lease", held(job))),
    setStage: async (job: Held, stage: "extraction" | "validation" | "indexing", pageCount?: number) =>
      void check(await db.rpc("set_job_stage", { ...held(job), p_stage: stage, p_page_count: (pageCount ?? null) as number })),
    savePage: async (job: Held, page: number, output: ExtractedPage) => void check(await db.rpc("save_page", {
      ...held(job), p_page: page, p_method: output.method, p_extractor: output.extractor, p_width: output.width, p_height: output.height,
      p_rotation: output.rotation, p_content: output.content as unknown as Json, p_warnings: output.warnings as unknown as Json,
    })),
    async loadPages(job: Held) {
      const rows = check(await db.rpc("load_pages", held(job)));
      return rows.map(({ page_no, ...row }) => ({ page: page_no, ...row }) as unknown as StoredPage);
    },
    saveExtraction: async (job: Held, extraction: Extraction, facts: Fact[]) => void check(await db.rpc("save_extraction", {
      ...held(job), p_type: extraction.type, p_data: extraction as unknown as Json, p_facts: facts as unknown as Json,
    })),
    savePassages: async (job: Held, passages: Passage[]) => void check(await db.rpc("save_chunks", { ...held(job), p_chunks: passages as unknown as Json })),
    publish: async (job: Held, passages: number, facts: number) => void check(await db.rpc("publish_document", { ...held(job), p_chunk_count: passages, p_fact_count: facts })),
    ledger: (job: Held): Ledger => ({
      async reserve(model, page) {
        const [row] = check(await db.rpc("reserve_model_call", { ...held(job), p_purpose: "page", p_model: model, p_page: page }));
        return { callId: row!.call_id, reason: row!.reason, waitSeconds: row!.wait_seconds, failures: row!.failures };
      },
      // A report that does not arrive changes nothing: the call was counted when it was reserved.
      async finish(callId, { outcome, status, tokensIn, tokensOut, ms, retrySeconds }) {
        const none = null as unknown as number;
        await db.rpc("finish_model_call", {
          p_call: callId, p_outcome: outcome, p_status: status ?? none, p_tokens_in: tokensIn ?? none, p_tokens_out: tokensOut ?? none, p_ms: Math.round(ms), p_retry_seconds: retrySeconds ?? none,
        });
      },
    }),
    fail: async (job: Held, kind: FailureKind, code: string, details: { page?: number; waitSeconds?: number }) => void check(await db.rpc("fail_job", {
      ...held(job), p_kind: kind, p_code: code, p_page: (details.page ?? null) as number, p_wait_seconds: (details.waitSeconds ?? null) as number,
    })),
    yield: async (job: Held) => void check(await db.rpc("yield_job", held(job))),

    claimCleanup: async () => check(await db.rpc("claim_cleanup", { p_limit: 20 })),
    /** `block` leaves a one-byte placeholder that the path's upload token cannot replace. */
    async removeObject(path: string, action: string) {
      const { error } = action === "block"
        ? await files.upload(path, "x", { contentType: "application/pdf", upsert: true })
        : await files.remove([path]);
      if (error) return void check(await db.rpc("fail_cleanup", { p_path: path, p_error: error.name }));
      check(await db.rpc("complete_cleanup", { p_path: path, p_action: action }));
    },
  };
}
export type Store = ReturnType<typeof createStore>;
