import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { AppError } from "@/lib/http/errors";
import { summarizeDocuments } from "./summary";

const PER_PAGE = 500;
const unavailable = () => new AppError(503, "database_unavailable", "Try again in a moment.");

export async function getPracticeOverview(firmId: string, userId: string, workspaces: { id: string; name: string }[]) {
  // The caller has authorized the firm. Workspaces and documents are both read under the session's RLS.
  const db = await createServerSupabase();
  const profile = db.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  const [person, documents] = await Promise.all([profile, listSummaries(db, firmId, workspaces.map(({ id }) => id))]);
  if (person.error) throw unavailable();

  const counts = new Map<string, number>();
  for (const { workspace_id } of documents) counts.set(workspace_id, (counts.get(workspace_id) ?? 0) + 1);
  return {
    firstName: person.data?.display_name.trim().split(/\s+/)[0] || null,
    summary: summarizeDocuments(documents.map(({ status, review_count }) => ({ status, reviewCount: review_count }))),
    clients: workspaces.map((workspace) => ({ ...workspace, count: counts.get(workspace.id) ?? 0 })),
  };
}

async function listSummaries(db: Awaited<ReturnType<typeof createServerSupabase>>, firmId: string, workspaceIds: string[]) {
  if (!workspaceIds.length) return [];
  const query = () => db.from("documents").select("id, workspace_id, status, review_count")
    .eq("firm_id", firmId).in("workspace_id", workspaceIds).order("id").limit(PER_PAGE);
  const first = await query();
  if (first.error) throw unavailable();
  const documents = first.data;
  let lastPage = first.data;
  while (lastPage.length === PER_PAGE) {
    const next = await query().gt("id", lastPage.at(-1)!.id);
    if (next.error) throw unavailable();
    lastPage = next.data;
    documents.push(...lastPage);
  }
  return documents;
}
