import { answerProvider } from "@/lib/answers/provider";
import { requireDocument, requireWorkspace } from "@/lib/auth/guards";
import { chatStore } from "@/lib/chat/mutations";
import { runChat } from "@/lib/chat/workflow";
import { AppError, notFound } from "@/lib/http/errors";
import { json, readJson, route } from "@/lib/http/route";
import { questionSchema } from "@/lib/retrieval/evidence";

export const maxDuration = 55;

export const GET = route<{ workspaceId: string }>(async (_request, { workspaceId }) => {
  const access = await requireWorkspace(workspaceId);
  return json({ messages: await chatStore(access).history() });
});

export const POST = route<{ workspaceId: string }>(async (request, { workspaceId }) => {
  const access = await requireWorkspace(workspaceId);
  const { question, documentId } = await readJson(request, questionSchema);
  if (documentId && (await requireDocument(documentId)).workspace.id !== access.workspace.id) throw notFound();

  const store = chatStore(access);
  const provider = answerProvider(store.ledger);
  const message = await runChat(question, { ...store.forQuestion(question, documentId ?? null, provider.model), generate: provider.generate }, documentId ?? null);
  if (!message) throw new AppError(409, "index_changed", "Searchable documents changed while answering. Ask again to use the latest index.");
  return json({ message }, 201);
});
