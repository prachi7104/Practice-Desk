import { after } from "next/server";
import { requireWorkspace } from "@/lib/auth/guards";
import { getDocument } from "@/lib/documents/queries";
import { json, readJson, route } from "@/lib/http/route";
import { runWorker } from "@/lib/processing/worker";
import { finalizeUpload } from "@/lib/uploads/service";
import { finalizeUploadBody } from "@/lib/uploads/schemas";

export const maxDuration = 170; // see worker.ts

export const POST = route<{ workspaceId: string }>(async (request, { workspaceId }) => {
  const startedAt = Date.now();
  const { userId, workspace } = await requireWorkspace(workspaceId);
  const { uploadId } = await readJson(request, finalizeUploadBody);
  // Starts work sooner than the scheduler would. If this never runs, the scheduler still will.
  after(() => runWorker({}, startedAt));
  const { documentId, duplicate } = await finalizeUpload(userId, workspace.id, uploadId);
  return json({ duplicate, document: await getDocument(documentId) }, duplicate ? 200 : 202);
});
