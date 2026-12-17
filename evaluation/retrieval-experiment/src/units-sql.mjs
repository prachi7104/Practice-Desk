// Builds experiment.retrieval_units() from the RELEASED chat_retrieve text, so the dense and hybrid strategies
// see exactly the retrieval units (split rows, block-aligned paragraphs, clauses, annotations, facts) and the
// exact source enrichment (box, fact source line, parent context) that BM25 ranks. Nothing is retyped by hand:
// the CTEs and joins are sliced out of supabase/migrations/20261218040000_retrieval.sql.
import { readFileSync } from "node:fs";

function slice(text, start, end, label) {
  const a = text.indexOf(start);
  const b = text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`Cannot find ${label} in the released retrieval SQL`);
  return text.slice(a, b);
}

export function unitsSql(migrationPath) {
  const source = readFileSync(migrationPath, "utf8");
  const scopeAndRaw = slice(source, "with documents as materialized (", "), terms as materialized (", "raw CTE");
  const objectStart = "select coalesce(jsonb_agg(jsonb_build_object(";
  const objectBody = slice(source, objectStart, "'score', r.score, 'bridge', r.bridge", "candidate object");
  const joins = slice(source, "\n  left join public.document_pages p on p.document_id = r.document_id", "\n\n  return v_candidates;", "enrichment joins");
  const object = objectBody.slice(objectStart.length);
  const enrichment = joins.trimEnd().replace(/;$/, "");
  return `
create schema if not exists experiment;
revoke all on schema experiment from public;
-- Same signature and scope check as public.chat_retrieve, minus ranking: returns every published unit in scope.
create or replace function experiment.retrieval_units(p_actor uuid, p_workspace uuid, p_document uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  v_firm uuid;
  v_snapshot jsonb;
  v_candidates jsonb;
begin
  select s.firm, s.snapshot into v_firm, v_snapshot from private.chat_scope(p_actor, p_workspace, p_document) s;

  ${scopeAndRaw}), all_hits as (
    select r.*, 0::float8 as score, 1::bigint as page_rank, false as bridge from raw r
  )
  select coalesce(jsonb_agg(jsonb_build_object(${object}'score', 0, 'bridge', false
  ) || jsonb_build_object(
    'firmId', v_firm, 'workspaceId', ${"$"}{WS}, 'seq', r.seq,
    'searchText', case when r.kind = 'fact' then concat_ws(' ', r.role, r.name, r.value,
        case when r.fact_kind = 'identifier' then 'GSTIN registration' end)
      when r.body = chunk.text then r.body
      else r.body || ' ' || coalesce(r.section, '') || case when r.kind = 'rows' then ' ' || coalesce(r.header, '') else '' end end,
    'fullBody', r.body, 'header', r.header, 'chunkSeq', r.seq
  ) order by r.id), '[]'::jsonb)
  into v_candidates from all_hits r
  left join public.chunks chunk on r.kind <> 'fact' and chunk.document_id = r.document_id
    and chunk.generation = r.generation and chunk.seq = r.seq${enrichment};

  return v_candidates;
end $fn$;
revoke all on function experiment.retrieval_units(uuid, uuid, uuid) from public, anon, authenticated;
grant usage on schema experiment to service_role;
grant execute on function experiment.retrieval_units(uuid, uuid, uuid) to service_role;
`.replace("${WS}", "p_workspace");
}
