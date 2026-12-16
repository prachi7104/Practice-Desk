-- Upload lifecycle: reserve, verify, finalize, clean up. All functions are service_role only.
--
-- The path a browser may write to is never the path a document is served from. Supabase checks for an
-- existing object when a signed upload starts, so two overlapping uploads with one token might both
-- finish. The server therefore copies the exact bytes it hashed to a path that never had a token.

-- Locks the actor's membership and assignment, so access cannot be removed mid-transaction.
create function private.require_workspace(p_actor uuid, p_workspace uuid, out firm_id uuid, out role public.member_role)
language plpgsql security definer set search_path = '' as $$
begin
  select w.firm_id into firm_id from public.workspaces w where w.id = p_workspace;
  select m.role into role from public.firm_memberships m
  where m.firm_id = require_workspace.firm_id and m.user_id = p_actor for share;
  if role is null then raise exception 'not_found' using errcode = 'PD404'; end if;
  if role not in ('owner', 'admin') then
    perform 1 from public.workspace_memberships wm
    where wm.workspace_id = p_workspace and wm.user_id = p_actor for share;
    if not found then raise exception 'not_found' using errcode = 'PD404'; end if;
  end if;
end $$;

create function private.media_limit(p_media_type text) returns text
language sql immutable security definer set search_path = '' as $$
  select case when p_media_type = 'application/pdf' then 'pdfs_per_workspace' else 'images_per_workspace' end
$$;

create function public.init_upload(p_actor uuid, p_workspace uuid, p_filename text, p_media_type text, p_size bigint)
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

  -- One short lock for every capacity decision, so parallel requests cannot all see the same room.
  perform pg_advisory_xact_lock(7104, 1);
  if (select count(*) from private.uploads u where u.user_id = p_actor and u.state = 'reserved' and u.expires_at > now())
     >= private.limit_of('active_uploads_per_user') then
    raise exception 'limit_active_uploads' using errcode = 'PD409';
  end if;
  if (select count(*) from public.documents d where d.workspace_id = p_workspace and private.media_limit(d.media_type) = v_kind)
     + (select count(*) from private.uploads u where u.workspace_id = p_workspace and u.state = 'reserved' and u.expires_at > now()
        and private.media_limit(u.declared_type) = v_kind) >= private.limit_of(v_kind, v_firm) then
    raise exception 'limit_documents' using errcode = 'PD409';
  end if;
  -- A token allows a file of the maximum size whatever was declared, so that is what gets reserved.
  if (select coalesce(sum(d.size_bytes), 0) from public.documents d where d.firm_id = v_firm)
     + (select coalesce(sum(c.held_bytes), 0) from private.storage_cleanup c where c.firm_id = v_firm)
     + v_hold > private.limit_of('storage_bytes_per_firm', v_firm) then
    raise exception 'limit_firm_storage' using errcode = 'PD409';
  end if;
  -- The larger of what we have recorded and what Storage really holds, in case the two ever differ.
  if greatest(
       (select coalesce(sum(d.size_bytes), 0) from public.documents d) + (select coalesce(sum(c.held_bytes), 0) from private.storage_cleanup c),
       (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o where o.bucket_id = 'documents')
     ) + v_hold > private.limit_of('storage_bytes_total') then
    raise exception 'limit_total_storage' using errcode = 'PD409';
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

-- The caller's own reservation, locked, with access checked again.
create function private.my_upload(p_actor uuid, p_workspace uuid, p_upload uuid) returns private.uploads
language plpgsql security definer set search_path = '' as $$
declare v private.uploads;
begin
  perform private.require_workspace(p_actor, p_workspace);
  select * into v from private.uploads u
  where u.id = p_upload and u.workspace_id = p_workspace and u.user_id = p_actor for update;
  if not found then raise exception 'upload_not_found' using errcode = 'PD404'; end if;
  return v;
end $$;

create function public.begin_finalize(p_actor uuid, p_workspace uuid, p_upload uuid)
returns table (path text, document_id uuid, duplicate boolean, rejection text)
language plpgsql security definer set search_path = '' as $$
declare v private.uploads := private.my_upload(p_actor, p_workspace, p_upload);
begin
  if v.state = 'expired' or (v.state = 'reserved' and v.expires_at <= now()) then
    raise exception 'upload_expired' using errcode = 'PD410';
  end if;
  return query select v.incoming_path, v.document_id, v.duplicate, v.rejection;
end $$;

-- Closes a reservation and makes its incoming object due for cleanup at once.
create function private.close_upload(p_upload private.uploads, p_state private.upload_state, p_document uuid, p_duplicate boolean, p_rejection text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update private.uploads set state = p_state, document_id = p_document, duplicate = p_duplicate, rejection = p_rejection where id = p_upload.id;
  update private.storage_cleanup set next_attempt_at = now() where path = p_upload.incoming_path;
end $$;

create function public.reject_upload(p_actor uuid, p_workspace uuid, p_upload uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.uploads := private.my_upload(p_actor, p_workspace, p_upload);
begin
  if v.state = 'reserved' then perform private.close_upload(v, 'rejected', null, null, p_reason); end if;
end $$;

-- For a reservation whose token was never issued, so nothing can ever arrive at its path.
create function public.abandon_upload(p_actor uuid, p_upload uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.uploads;
begin
  delete from private.uploads where id = p_upload and user_id = p_actor and state = 'reserved' returning * into v;
  if found then delete from private.storage_cleanup where path = v.incoming_path; end if;
end $$;

-- Called with facts the server worked out from the stored bytes. Finishes at once for a duplicate;
-- otherwise returns a fresh path for the verified copy, already scheduled for removal in case the
-- server stops before finalize_upload adopts it.
create function public.stage_upload(p_actor uuid, p_workspace uuid, p_upload uuid, p_sha256_hex text, p_size bigint)
returns table (document_id uuid, path text)
language plpgsql security definer set search_path = '' as $$
declare v private.uploads := private.my_upload(p_actor, p_workspace, p_upload); v_document uuid; v_path text;
begin
  if v.state = 'finalized' then return query select v.document_id, null::text; return; end if;
  if v.state <> 'reserved' then raise exception 'upload_expired' using errcode = 'PD410'; end if;
  select d.id into v_document from public.documents d where d.workspace_id = p_workspace and d.sha256 = decode(p_sha256_hex, 'hex');
  if found then
    perform private.close_upload(v, 'finalized', v_document, true, null);
    return query select v_document, null::text; return;
  end if;
  v_path := format('files/%s/%s/%s', v.firm_id, v.workspace_id, gen_random_uuid());
  insert into private.storage_cleanup (path, firm_id, held_bytes, next_attempt_at)
  values (v_path, v.firm_id, p_size, now() + interval '15 minutes');
  return query select null::uuid, v_path;
end $$;

create function public.finalize_upload(p_actor uuid, p_workspace uuid, p_upload uuid, p_path text, p_sha256_hex text, p_size bigint, p_media_type text)
returns table (document_id uuid, duplicate boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v private.uploads := private.my_upload(p_actor, p_workspace, p_upload);
  v_document uuid; v_kind text := private.media_limit(p_media_type);
begin
  if v.state = 'finalized' then
    -- Another request for this reservation finished first, so this one's copy is not needed.
    update private.storage_cleanup c set next_attempt_at = now() where c.path = p_path;
    return query select v.document_id, v.duplicate; return;
  end if;
  if v.state <> 'reserved' then raise exception 'upload_expired' using errcode = 'PD410'; end if;

  -- Makes identical files uploaded at the same moment take turns: the second finds the first.
  perform 1 from public.workspaces w where w.id = p_workspace for no key update;
  select d.id into v_document from public.documents d where d.workspace_id = p_workspace and d.sha256 = decode(p_sha256_hex, 'hex');
  if found then
    update private.storage_cleanup c set next_attempt_at = now() where c.path = p_path;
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
  values (v.firm_id, v.workspace_id, v.filename, p_media_type, p_size, decode(p_sha256_hex, 'hex'), p_path, p_actor)
  returning id into v_document;
  insert into private.jobs (firm_id, workspace_id, document_id, deadline_at)
  values (v.firm_id, v.workspace_id, v_document, now() + make_interval(hours => private.limit_of('job_max_age_hours')::int));
  perform private.close_upload(v, 'finalized', v_document, false, null);
  return query select v_document, false;
end $$;

create function public.get_document_source(p_actor uuid, p_document uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.documents;
begin
  select * into v from public.documents where id = p_document;
  if not found then raise exception 'not_found' using errcode = 'PD404'; end if;
  perform private.require_workspace(p_actor, v.workspace_id);
  return v.storage_path;
end $$;

-- Cleanup -------------------------------------------------------------------------------------------
-- Deleting an object would let its still-valid token upload again. So while a token lives, the worker
-- overwrites the object with a one-byte placeholder ('block'), which the token cannot replace. It
-- deletes the placeholder an hour after the token has expired.
create function public.claim_cleanup(p_limit integer) returns table (path text, action text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    select c.path from private.storage_cleanup c
    where c.next_attempt_at <= now() and not exists (select 1 from public.documents d where d.storage_path = c.path)
    order by c.next_attempt_at limit p_limit for update skip locked
  ), claimed as (
    -- Retries back off to once an hour. The row stays until the object is really gone.
    update private.storage_cleanup c
    set attempts = c.attempts + 1, next_attempt_at = now() + least(interval '1 hour', interval '2 minutes' * power(2, least(c.attempts, 10)))
    from due where c.path = due.path
    returning c.path, c.token_expires_at
  ), expired as (
    update private.uploads u set state = 'expired' from claimed where u.incoming_path = claimed.path and u.state = 'reserved'
  )
  select claimed.path, case when claimed.token_expires_at + interval '1 hour' > now() then 'block' else 'delete' end from claimed;
end $$;

create function public.complete_cleanup(p_path text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'block' then
    update private.storage_cleanup set held_bytes = 0, blocked_at = now(), attempts = 0, last_error = null,
      next_attempt_at = token_expires_at + interval '1 hour' where path = p_path;
  elsif p_action = 'delete' then
    delete from private.storage_cleanup where path = p_path;
  end if;
end $$;

create function public.fail_cleanup(p_path text, p_error text) returns void
language sql security definer set search_path = '' as $$
  update private.storage_cleanup set last_error = left(p_error, 100) where path = p_path
$$;

revoke all on function
  private.require_workspace(uuid, uuid), private.media_limit(text), private.my_upload(uuid, uuid, uuid),
  private.close_upload(private.uploads, private.upload_state, uuid, boolean, text)
from public, anon, authenticated, service_role;
revoke all on function
  public.init_upload(uuid, uuid, text, text, bigint), public.begin_finalize(uuid, uuid, uuid), public.reject_upload(uuid, uuid, uuid, text),
  public.abandon_upload(uuid, uuid), public.stage_upload(uuid, uuid, uuid, text, bigint),
  public.finalize_upload(uuid, uuid, uuid, text, text, bigint, text), public.get_document_source(uuid, uuid),
  public.claim_cleanup(integer), public.complete_cleanup(text, text), public.fail_cleanup(text, text)
from public, anon, authenticated;
grant execute on function
  public.init_upload(uuid, uuid, text, text, bigint), public.begin_finalize(uuid, uuid, uuid), public.reject_upload(uuid, uuid, uuid, text),
  public.abandon_upload(uuid, uuid), public.stage_upload(uuid, uuid, uuid, text, bigint),
  public.finalize_upload(uuid, uuid, uuid, text, text, bigint, text), public.get_document_source(uuid, uuid),
  public.claim_cleanup(integer), public.complete_cleanup(text, text), public.fail_cleanup(text, text)
to service_role;
