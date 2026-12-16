-- Fixes from review.
--
-- 1. Each finalize call used to stage its own copy without checking room, so repeating the call could
--    store far more than the limits allow. Now an upload has one copy, reused by every repeat, and the
--    limits are checked before anything is written.
-- 2. Publishing a document and finalizing a duplicate of it could deadlock.

alter table private.uploads add column staged_path text unique, add column staged_sha256 bytea;

-- A person holds 10 MB per unfinished upload. Twenty let one client user block a whole practice.
update private.limits set value = 5 where name = 'active_uploads_per_user';

-- Takes the one lock for every capacity decision, so parallel requests cannot all see the same room.
create function private.require_storage(p_firm uuid, p_bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7104, 1);
  if (select coalesce(sum(d.size_bytes), 0) from public.documents d where d.firm_id = p_firm)
     + (select coalesce(sum(c.held_bytes), 0) from private.storage_cleanup c where c.firm_id = p_firm)
     + p_bytes > private.limit_of('storage_bytes_per_firm', p_firm) then
    raise exception 'limit_firm_storage' using errcode = 'PD409';
  end if;
  -- The larger of what we have recorded and what Storage really holds, in case the two ever differ.
  if greatest(
       (select coalesce(sum(d.size_bytes), 0) from public.documents d) + (select coalesce(sum(c.held_bytes), 0) from private.storage_cleanup c),
       (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o where o.bucket_id = 'documents')
     ) + p_bytes > private.limit_of('storage_bytes_total') then
    raise exception 'limit_total_storage' using errcode = 'PD409';
  end if;
end $$;

create or replace function public.init_upload(p_actor uuid, p_workspace uuid, p_filename text, p_media_type text, p_size bigint)
returns table (upload_id uuid, path text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_firm uuid; v_id uuid := gen_random_uuid(); v_path text; v_expires timestamptz;
  v_hold bigint := private.limit_of('file_bytes'); v_kind text := private.media_limit(p_media_type);
begin
  select a.firm_id into v_firm from private.require_workspace(p_actor, p_workspace) a;
  if p_media_type not in ('application/pdf', 'image/png', 'image/jpeg') then
    raise exception 'unsupported_type' using errcode = 'PD415';
  end if;
  if p_size > v_hold then raise exception 'file_too_large' using errcode = 'PD413'; end if;

  -- A token allows a file of the maximum size whatever was declared, so that is what gets reserved.
  perform private.require_storage(v_firm, v_hold); -- also takes the lock the two counts below rely on
  if (select count(*) from private.uploads u where u.user_id = p_actor and u.state = 'reserved' and u.expires_at > now())
     >= private.limit_of('active_uploads_per_user') then
    raise exception 'limit_active_uploads' using errcode = 'PD409';
  end if;
  if (select count(*) from public.documents d where d.workspace_id = p_workspace and private.media_limit(d.media_type) = v_kind)
     + (select count(*) from private.uploads u where u.workspace_id = p_workspace and u.state = 'reserved' and u.expires_at > now()
        and private.media_limit(u.declared_type) = v_kind) >= private.limit_of(v_kind, v_firm) then
    raise exception 'limit_documents' using errcode = 'PD409';
  end if;

  v_path := format('incoming/%s/%s', v_firm, v_id);
  v_expires := now() + make_interval(mins => private.limit_of('upload_minutes')::int);
  insert into private.uploads (id, firm_id, workspace_id, user_id, filename, declared_type, declared_size, incoming_path, expires_at)
  values (v_id, v_firm, p_workspace, p_actor, p_filename, p_media_type, p_size, v_path, v_expires);
  -- Written now, not at the end, so a crash at any later point still leaves the object scheduled for removal.
  insert into private.storage_cleanup (path, firm_id, held_bytes, token_expires_at, next_attempt_at)
  values (v_path, v_firm, v_hold, now() + make_interval(mins => private.limit_of('token_minutes')::int), v_expires);
  return query select v_id, v_path, v_expires;
end $$;

-- Called with facts the server worked out from the stored bytes. Finishes at once for a duplicate.
-- Otherwise returns the one path for this upload's verified copy, already scheduled for removal in case
-- the server stops before finalize_upload adopts it.
drop function public.stage_upload(uuid, uuid, uuid, text, bigint);
create function public.stage_upload(p_actor uuid, p_workspace uuid, p_upload uuid, p_sha256_hex text, p_size bigint, p_media_type text)
returns table (document_id uuid, path text)
language plpgsql security definer set search_path = '' as $$
declare
  v private.uploads := private.my_upload(p_actor, p_workspace, p_upload);
  v_document uuid; v_path text; v_kind text := private.media_limit(p_media_type); v_sha bytea := decode(p_sha256_hex, 'hex');
begin
  if v.state = 'finalized' then return query select v.document_id, null::text; return; end if;
  if v.state <> 'reserved' then raise exception 'upload_expired' using errcode = 'PD410'; end if;
  select d.id into v_document from public.documents d where d.workspace_id = p_workspace and d.sha256 = v_sha;
  if found then
    perform private.close_upload(v, 'finalized', v_document, true, null);
    return query select v_document, null::text; return;
  end if;

  -- A repeat shares the first call's copy, unless cleanup has already taken that one.
  if exists (select 1 from private.storage_cleanup c where c.path = v.staged_path and c.attempts = 0) then
    if v.staged_sha256 <> v_sha then raise exception 'upload_expired' using errcode = 'PD410'; end if;
    return query select null::uuid, v.staged_path; return;
  end if;
  if (select count(*) from public.documents d where d.workspace_id = p_workspace and private.media_limit(d.media_type) = v_kind)
     >= private.limit_of(v_kind, v.firm_id) then
    raise exception 'limit_documents' using errcode = 'PD409';
  end if;
  -- The file has arrived and its token cannot replace it, so it now holds its real size, not the maximum.
  update private.storage_cleanup c set held_bytes = p_size where c.path = v.incoming_path and c.held_bytes > p_size;
  perform private.require_storage(v.firm_id, p_size);

  v_path := format('files/%s/%s/%s', v.firm_id, v.workspace_id, gen_random_uuid());
  insert into private.storage_cleanup (path, firm_id, held_bytes, next_attempt_at)
  values (v_path, v.firm_id, p_size, now() + interval '15 minutes');
  update private.uploads set staged_path = v_path, staged_sha256 = v_sha where id = v.id;
  return query select null::uuid, v_path;
end $$;

-- A copy that turns out not to be needed is left to its 15-minute schedule. Removing it sooner could
-- overtake a parallel call that is still writing it, and leave a file nothing knows about.
create or replace function public.finalize_upload(p_actor uuid, p_workspace uuid, p_upload uuid, p_path text, p_sha256_hex text, p_size bigint, p_media_type text)
returns table (document_id uuid, duplicate boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v private.uploads := private.my_upload(p_actor, p_workspace, p_upload);
  v_document uuid; v_kind text := private.media_limit(p_media_type); v_sha bytea := decode(p_sha256_hex, 'hex');
begin
  if v.state = 'finalized' then return query select v.document_id, v.duplicate; return; end if;
  if v.state <> 'reserved' or p_path is distinct from v.staged_path or v_sha is distinct from v.staged_sha256 then
    raise exception 'upload_expired' using errcode = 'PD410';
  end if;

  -- Makes identical files uploaded at the same moment take turns: the second finds the first.
  perform 1 from public.workspaces w where w.id = p_workspace for no key update;
  select d.id into v_document from public.documents d where d.workspace_id = p_workspace and d.sha256 = v_sha;
  if found then
    perform private.close_upload(v, 'finalized', v_document, true, null);
    return query select v_document, true; return;
  end if;
  if (select count(*) from public.documents d where d.workspace_id = p_workspace and private.media_limit(d.media_type) = v_kind)
     >= private.limit_of(v_kind, v.firm_id) then
    raise exception 'limit_documents' using errcode = 'PD409';
  end if;

  -- Adopt the copy. If cleanup has already claimed it, the file may be gone, so refuse.
  delete from private.storage_cleanup c
  where c.path = p_path and c.firm_id = v.firm_id and c.attempts = 0 and c.token_expires_at is null;
  if not found then raise exception 'upload_expired' using errcode = 'PD410'; end if;
  insert into public.documents (firm_id, workspace_id, filename, media_type, size_bytes, sha256, storage_path, uploaded_by)
  values (v.firm_id, v.workspace_id, v.filename, p_media_type, p_size, v_sha, p_path, p_actor)
  returning id into v_document;
  insert into private.jobs (firm_id, workspace_id, document_id, deadline_at)
  values (v.firm_id, v.workspace_id, v_document, now() + make_interval(hours => private.limit_of('job_max_age_hours')::int));
  perform private.close_upload(v, 'finalized', v_document, false, null);
  return query select v_document, false;
end $$;

-- Same as before except `for no key update`: a duplicate's foreign key check no longer waits for this,
-- which it did while holding the workspace row that this function needs next.
create or replace function public.publish_document(p_job uuid, p_lease uuid, p_chunk_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease); v_pages integer; v_saved integer; v_last integer;
begin
  select page_count into v_pages from public.documents where id = v.document_id and stage = 'indexing' for no key update;
  select count(*), max(page_no) into v_saved, v_last from public.document_pages where document_id = v.document_id;
  if v_pages is null or v_saved <> v_pages or v_last <> v_pages then raise exception 'incomplete_pages' using errcode = 'PD409'; end if;
  delete from public.chunks where document_id = v.document_id and (generation <> v.generation or seq > p_chunk_count);
  select count(*) into v_saved from public.chunks where document_id = v.document_id;
  if p_chunk_count < 1 or v_saved <> p_chunk_count then raise exception 'incomplete_index' using errcode = 'PD409'; end if;

  update public.documents set status = 'ready', ready_at = now(), updated_at = now(), index_generation = v.generation,
    pages_done = v_pages, error_code = null, error_page = null, next_attempt_at = null where id = v.document_id;
  update public.workspaces set index_version = index_version + 1 where id = v.workspace_id;
  update private.jobs set state = 'succeeded', lease_token = null, lease_expires_at = null, last_error = null where id = v.id;
end $$;

revoke all on function private.require_storage(uuid, bigint) from public, anon, authenticated, service_role;
revoke all on function public.stage_upload(uuid, uuid, uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.stage_upload(uuid, uuid, uuid, text, bigint, text) to service_role;
