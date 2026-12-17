-- Keep the retrieval and write implementations internal. Only these validated entry points retain grants.
alter function public.chat_retrieve(uuid, uuid, uuid, jsonb, text[], text[], text[], text[], boolean, boolean) set schema private;
alter function public.chat_finish(uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb) set schema private;

revoke all on function private.chat_retrieve(uuid, uuid, uuid, jsonb, text[], text[], text[], text[], boolean, boolean),
  private.chat_finish(uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb)
  from public, anon, authenticated, service_role;

create function private.require_chat_snapshot(p_snapshot jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_snapshot) is distinct from 'object' then
    raise exception 'invalid_chat_snapshot' using errcode = '22023';
  end if;
  if (p_snapshot - array['version', 'scope', 'ready', 'processing', 'failed']) <> '{}'::jsonb
    or jsonb_typeof(p_snapshot->'version') is distinct from 'string'
    or jsonb_typeof(p_snapshot->'scope') is distinct from 'string'
    or coalesce(p_snapshot->>'version', '') !~ '^(0|[1-9][0-9]{0,18})$'
    or coalesce(p_snapshot->>'scope', '') !~ '^[0-9a-f]{32}$'
    or exists (
      select 1 from unnest(array['ready', 'processing', 'failed']) as field(key)
      where jsonb_typeof(p_snapshot->field.key) is distinct from 'number'
        or coalesce(p_snapshot->>field.key, '') !~ '^(0|[1-9][0-9]{0,9})$'
    ) then
    raise exception 'invalid_chat_snapshot' using errcode = '22023';
  end if;
end $$;

revoke all on function private.require_chat_snapshot(jsonb) from public, anon, authenticated, service_role;

-- Reject SQL NULL and JSON null before either internal comparison or write.
create function public.chat_retrieve(p_actor uuid, p_workspace uuid, p_document uuid, p_snapshot jsonb,
  p_direct text[], p_expanded text[], p_exact text[], p_roles text[], p_temporal boolean, p_identifiers boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_chat_snapshot(p_snapshot);
  return private.chat_retrieve(p_actor, p_workspace, p_document, p_snapshot,
    p_direct, p_expanded, p_exact, p_roles, p_temporal, p_identifiers);
end $$;

create function public.chat_finish(p_actor uuid, p_workspace uuid, p_document uuid, p_snapshot jsonb,
  p_key text, p_answer_key text, p_question text, p_result jsonb, p_cache_evidence jsonb, p_cache_answer jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_chat_snapshot(p_snapshot);
  return private.chat_finish(p_actor, p_workspace, p_document, p_snapshot,
    p_key, p_answer_key, p_question, p_result, p_cache_evidence, p_cache_answer);
end $$;

revoke all on function public.chat_retrieve(uuid, uuid, uuid, jsonb, text[], text[], text[], text[], boolean, boolean),
  public.chat_finish(uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.chat_retrieve(uuid, uuid, uuid, jsonb, text[], text[], text[], text[], boolean, boolean),
  public.chat_finish(uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb)
  to service_role;
