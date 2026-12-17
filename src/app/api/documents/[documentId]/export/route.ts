import { requireDocument } from "@/lib/auth/guards";
import { getDocument, getExtraction, getGeneration, getPage } from "@/lib/documents/queries";
import { AppError } from "@/lib/http/errors";
import { route } from "@/lib/http/route";
import { createServerSupabase } from "@/lib/supabase/server";

/** Everything read from a Ready document as one JSON file. Sent page by page, so its size has no limit. */
export const GET = route<{ documentId: string }>(async (_request, params) => {
  const { documentId } = await requireDocument(params.documentId);
  const [document, generation] = await Promise.all([getDocument(documentId), getGeneration(documentId)]);
  if (document.status !== "ready" || generation === 0) throw new AppError(409, "not_ready", "This document has nothing to export yet.");
  const extraction = await getExtraction(documentId, generation);
  const { filename, mediaType, pageCount, readyAt } = document;
  const head = { document: { id: documentId, filename, mediaType, pageCount, readyAt }, extraction };

  // Each place something was read from names the document too, so it still makes sense outside this file.
  const write = (value: unknown) => JSON.stringify(value, (key, entry) => (key === "source" && entry ? { documentId, ...entry }
    : key === "sources" && Array.isArray(entry) ? entry.map((source) => ({ documentId, ...source })) : entry));
  // Pages are read after this handler has returned, when the request's cookies can no longer be read.
  const reader = await createServerSupabase();
  const encoder = new TextEncoder();
  let next = 0;
  const body = new ReadableStream({
    async pull(controller) {
      if (next === 0) controller.enqueue(encoder.encode(`${write(head).slice(0, -1)},"pages":[`));
      else if (next > (pageCount ?? 0)) { controller.enqueue(encoder.encode("]}\n")); controller.close(); return; }
      else {
        const page = await getPage(documentId, generation, next, reader);
        // A newer reading was published meanwhile. Breaking off is better than a file with pages missing.
        if (!page) { controller.error(new Error("replaced")); return; }
        const { page: number, method, rotation, width, height, content } = page;
        controller.enqueue(encoder.encode(`${next > 1 ? "," : ""}${write({ page: number, method, rotation, width, height, content })}`));
      }
      next += 1;
    },
  });
  const ascii = filename.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_").slice(0, 80) || "document";
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${ascii}.json"`,
      "Cache-Control": "private, no-store", Vary: "Cookie",
    },
  });
});
