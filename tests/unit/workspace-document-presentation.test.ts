import { describe, expect, it, vi } from "vitest";
import { filterDocuments, statusForList, summarizeDocuments } from "@/lib/documents/summary";
import type { DocumentView } from "@/lib/documents/view";
import { uploadFile } from "@/components/app/upload";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/components/app/api", () => ({ api }));

function document(filename: string, status: DocumentView["status"], patch: Partial<DocumentView> = {}): DocumentView {
  return {
    id: filename, filename, status, mediaType: "application/pdf", sizeBytes: 12,
    stage: null, failedStage: null, problem: null, attempts: 0, nextAttemptAt: null,
    pageCount: null, pagesDone: 0, createdAt: "2026-12-01", readyAt: null, type: null,
    reviewCount: 0, refreshing: false, ...patch,
  };
}

const readyWithReview = document("Review Invoice.pdf", "ready", { reviewCount: 2, refreshing: true });
const waiting = document("Queued Scan.pdf", "queued", { problem: { code: "model_busy", message: "Waiting briefly", page: null } });
const queued = document("Queued Contract.pdf", "queued");
const failure = document("Missing Data.pdf", "failed");
const source = [readyWithReview, waiting, queued, failure];

describe("workspace document presentation", () => {
  it("keeps lifecycle counts exclusive and includes a Ready document in review independently", () => {
    expect(summarizeDocuments(source)).toEqual({ total: 4, ready: 1, processing: 2, failed: 1, review: 1, readyPercent: 25 });
    expect(summarizeDocuments([])).toEqual({ total: 0, ready: 0, processing: 0, failed: 0, review: 0, readyPercent: 0 });
  });

  it("distinguishes queued files from the same lifecycle state awaiting an automatic retry", () => {
    expect(statusForList(queued)).toBe("queued");
    expect(statusForList(waiting)).toBe("waiting");
    expect(filterDocuments(source, "queued", "waiting")).toEqual([waiting]);
    expect(filterDocuments(source, "queued", "queued")).toEqual([queued]);
  });

  it("applies filename and warning filters without changing the underlying document set", () => {
    expect(filterDocuments(source, "   INVOICE  ", "review")).toEqual([readyWithReview]);
    expect(filterDocuments(source, "invoice", "failed")).toEqual([]);
    expect(filterDocuments(source, "", "all")).toEqual(source);
  });

  it("cancels a reservation if the upload was aborted just after allocation", async () => {
    const controller = new AbortController();
    api.mockImplementation(async (path: string) => {
      if (path.endsWith("/init")) {
        controller.abort();
        return { uploadId: "reserved", uploadUrl: "http://127.0.0.1/private-upload" };
      }
      return {};
    });
    const workspaceId = "workspace";
    const file = new File(["local"], "document.pdf", { type: "application/pdf" });

    await expect(uploadFile(workspaceId, file, file.type, controller.signal, vi.fn())).rejects.toMatchObject({ name: "AbortError" });
    expect(api).toHaveBeenCalledWith("/api/workspaces/workspace/uploads/cancel", "POST", { uploadId: "reserved" });
    expect(api).toHaveBeenCalledTimes(2);
  });
});
