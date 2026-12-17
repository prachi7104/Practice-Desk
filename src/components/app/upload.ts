import type { DocumentView } from "@/lib/documents/view";
import { api, ApiError } from "./api";

export const MAX_BATCH = 20;
/** Each upload holds 10 MB of the practice's 100 MB until it finishes, so a batch goes up a few at a time. */
const AT_ONCE = 3;
const MAX_BYTES = 10 * 1024 * 1024;
const BY_EXTENSION: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };

export type UploadResult = { duplicate: boolean; document: DocumentView };

/** Problems worth catching before sending anything. The server decides for itself from the real bytes. */
export function checkFile(file: { name: string; size: number }): { mediaType: string } | { problem: string } {
  const mediaType = BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() ?? ""];
  if (!mediaType) return { problem: "Only PDF, PNG and JPEG files can be uploaded." };
  if (file.size === 0) return { problem: "This file is empty." };
  if (file.size > MAX_BYTES) return { problem: "Files can be up to 10 MB." };
  return { mediaType };
}

/** Reserve, send straight to private storage, then ask the server to verify and file it. */
export async function uploadFile(workspaceId: string, file: File, mediaType: string, signal: AbortSignal, onProgress: (share: number) => void): Promise<UploadResult> {
  const base = `/api/workspaces/${workspaceId}/uploads`;
  const { uploadId, uploadUrl } = await api<{ uploadId: string; uploadUrl: string }>(`${base}/init`, "POST", { filename: file.name, mediaType, size: file.size }, signal);
  let sent = false;
  try {
    signal.throwIfAborted();
    await send(uploadUrl, file, mediaType, signal, onProgress);
    sent = true;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await api<UploadResult>(`${base}/finalize`, "POST", { uploadId }, signal);
      } catch (error) {
        // Finalizing the same upload twice is safe, so a dropped connection or a busy server is worth another try.
        const temporary = !(error instanceof ApiError) || error.status === 503;
        if (signal.aborted || attempt === 3 || !temporary) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
  } catch (error) {
    // Frees the room this upload holds. One left while the server is filing it is allowed to finish.
    if (!(signal.aborted && sent)) void api(`${base}/cancel`, "POST", { uploadId }).catch(() => undefined);
    throw error;
  }
}

// XMLHttpRequest, because fetch cannot report upload progress.
function send(url: string, file: File, mediaType: string, signal: AbortSignal, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", mediaType);
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onload = () => (request.status < 300 ? resolve() : reject(new Error("The file couldn't be uploaded. Try again.")));
    request.onerror = () => reject(new Error("The connection dropped during the upload. Try again."));
    request.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
}

/** Runs every task, a few at a time. One failing does not stop the others. */
export async function runBatch(tasks: (() => Promise<void>)[], atOnce = AT_ONCE) {
  const waiting = [...tasks];
  await Promise.all(Array.from({ length: Math.min(atOnce, tasks.length) }, async () => {
    for (let task = waiting.shift(); task; task = waiting.shift()) await task();
  }));
}
