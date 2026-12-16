import { after } from "next/server";
import { requireWorkspace } from "@/lib/auth/guards";
import { json, readJson, route } from "@/lib/http/route";
import { runWorker } from "@/lib/processing/worker";
import { finalizeUploadBody } from "@/lib/uploads/schemas";
import { cancelUpload } from "@/lib/uploads/service";

export const maxDuration = 170; // see worker.ts

/** Gives back the room an unfinished upload holds. Does nothing to one that already finished. */
export const POST = route<{ workspaceId: string }>(async (request, { workspaceId }) => {
  const startedAt = Date.now();
  const { userId, workspace } = await requireWorkspace(workspaceId);
  const { uploadId } = await readJson(request, finalizeUploadBody);
  await cancelUpload(userId, workspace.id, uploadId);
  after(() => runWorker({}, startedAt)); // the cleanup is due now
  return json({ cancelled: true });
});
