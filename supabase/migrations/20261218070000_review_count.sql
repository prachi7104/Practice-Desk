-- documents.review_count is what the document list shows as "N to check". It counted every warning, info notes
-- included, so a document with nothing to check could say "1 to check". It now counts review warnings only,
-- the same as the inspector. Only this count changes; publishing works as before.

create or replace function public.publish_document(p_job uuid, p_lease uuid, p_chunk_count integer, p_fact_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease); v_saved integer; v_last integer; v_type text; v_review integer;
begin
  perform 1 from public.documents where id = v.document_id for no key update;
  select count(*), max(page_no) into v_saved, v_last from public.document_pages where document_id = v.document_id and generation = v.generation;
  if v.stage is distinct from 'indexing' or v.page_count is null or v_saved <> v.page_count or v_last <> v.page_count then
    raise exception 'incomplete_pages' using errcode = 'PD409';
  end if;
  select e.type, (select count(*) from jsonb_array_elements(e.data -> 'warnings') w where w ->> 'severity' = 'review')
  into v_type, v_review
  from public.extractions e where e.document_id = v.document_id and e.generation = v.generation;
  if v_type is null or (select count(*) from public.facts where document_id = v.document_id and generation = v.generation) <> p_fact_count then
    raise exception 'incomplete_extraction' using errcode = 'PD409';
  end if;
  delete from public.chunks where document_id = v.document_id and generation = v.generation and seq > p_chunk_count;
  select count(*) into v_saved from public.chunks where document_id = v.document_id and generation = v.generation;
  if p_chunk_count < 1 or v_saved <> p_chunk_count then raise exception 'incomplete_index' using errcode = 'PD409'; end if;

  update public.documents set status = 'ready', ready_at = now(), updated_at = now(), index_generation = v.generation, stage = 'indexing',
    page_count = v.page_count, pages_done = v.page_count, doc_type = v_type, review_count = v_review, refreshing = false,
    error_code = null, error_page = null, next_attempt_at = null where id = v.document_id;
  perform private.drop_unpublished(v.firm_id, v.document_id); -- which is now the previous generation
  update public.workspaces set index_version = index_version + 1 where id = v.workspace_id;
  update private.jobs set state = 'succeeded', lease_token = null, lease_expires_at = null, last_error = null where id = v.id;
end $$;

revoke all on function public.publish_document(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.publish_document(uuid, uuid, integer, integer) to service_role;

-- Correct the documents already published. Nothing else about them changes.
update public.documents d set review_count = (
  select count(*) from jsonb_array_elements(e.data -> 'warnings') w where w ->> 'severity' = 'review')
from public.extractions e
where e.document_id = d.id and e.generation = d.index_generation and d.index_generation > 0;
