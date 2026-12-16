import { after } from "next/server";
import { requireDocument, requireRole, STAFF } from "@/lib/auth/guards";
import { retryDocument } from "@/lib/documents/mutations";
import { getDocument } from "@/lib/documents/queries";
import { json, route } from "@/lib/http/route";
import { runWorker } from "@/lib/processing/worker";

export const maxDuration = 170; // see worker.ts

export const POST = route<{ documentId: string }>(async (_request, params) => {
  const startedAt = Date.now();
  const { userId, documentId } = requireRole(await requireDocument(params.documentId), STAFF);
  await retryDocument(userId, documentId);
  after(() => runWorker({}, startedAt));
  return json({ document: await getDocument(documentId) }, 202);
});
