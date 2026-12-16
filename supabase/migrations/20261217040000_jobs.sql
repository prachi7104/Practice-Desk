-- The processing queue. A worker claims one job, holds it with a lease, saves each page as it goes and
-- publishes everything in one transaction. Every worker write names its lease and is refused if that
-- lease has expired or moved on. All functions are service_role only.

-- Decides what happens after an attempt ends badly, and keeps the document's visible state in step.
--   permanent  fail now
--   transient  retry after 30 s, then 2 min, then fail; three attempts in all
--   deferred   the provider asked us to wait; not counted as an attempt
create function private.settle_job(p_job private.jobs, p_kind text, p_code text, p_page integer, p_wait_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_attempts integer := p_job.attempts - (p_kind = 'deferred')::int;
  v_wait integer := case when p_kind = 'deferred' then least(greatest(coalesce(p_wait_seconds, 60), 1), 21600)
                         when p_job.attempts <= 1 then 30 else 120 end;
  v_code text := p_code;
  v_fail boolean := p_kind = 'permanent' or (p_kind = 'transient' and p_job.attempts >= private.limit_of('job_attempts'));
begin
  if not v_fail and now() + make_interval(secs => v_wait) > p_job.deadline_at then
    v_fail := true; v_code := 'waited_too_long';
  end if;
  update private.jobs set
    state = case when v_fail then 'failed' else 'retry_wait' end::private.job_state,
    attempts = v_attempts, lease_token = null, lease_expires_at = null, last_error = p_code,
    next_attempt_at = case when v_fail then next_attempt_at else now() + make_interval(secs => v_wait) end
  where id = p_job.id;
  update public.documents d set
    status = case when v_fail then 'failed' else 'queued' end::public.document_status,
    failed_stage = case when v_fail then coalesce(d.stage, 'extraction') end,
    error_code = v_code, error_page = p_page, attempts = v_attempts, updated_at = now(),
    next_attempt_at = case when v_fail then null else now() + make_interval(secs => v_wait) end
  where d.id = p_job.document_id;
end $$;

-- Hands out at most one job. SKIP LOCKED alone cannot enforce totals, because two workers could both
-- count one running job and both start another. This lock makes counting and claiming one step.
create function public.claim_job()
returns table (job_id uuid, lease uuid, document_id uuid, path text, media_type text, sha256_hex text, attempt integer, max_pages integer, pages_saved integer[])
language plpgsql security definer set search_path = '' as $$
declare v private.jobs; v_lease uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(7104, 2);
  -- A worker that vanished: its attempt counts, so a file that kills workers cannot loop forever.
  for v in select * from private.jobs j where j.state = 'running' and j.lease_expires_at <= clock_timestamp() for update skip locked loop
    perform private.settle_job(v, 'transient', 'worker_lost', null, null);
  end loop;
  for v in select * from private.jobs j where j.state in ('queued', 'retry_wait') and j.deadline_at <= now() for update skip locked loop
    perform private.settle_job(v, 'permanent', 'waited_too_long', null, null);
  end loop;

  if (select count(*) from private.jobs j where j.state = 'running') >= private.limit_of('jobs_running_total') then return; end if;
  -- The practice served least recently goes first, then its oldest file.
  select j.* into v from private.jobs j
  where j.state in ('queued', 'retry_wait') and j.next_attempt_at <= now()
    and (select count(*) from private.jobs r where r.firm_id = j.firm_id and r.state = 'running') < private.limit_of('jobs_running_per_firm', j.firm_id)
  order by (select max(r.last_claimed_at) from private.jobs r where r.firm_id = j.firm_id) nulls first, j.created_at, j.id
  limit 1 for update of j skip locked;
  if not found then return; end if;

  update private.jobs j set state = 'running', attempts = j.attempts + 1, lease_token = v_lease, last_claimed_at = clock_timestamp(),
    lease_expires_at = clock_timestamp() + make_interval(secs => private.limit_of('job_lease_seconds')) where j.id = v.id;
  update public.documents d set status = 'processing', stage = 'extraction', error_code = null, error_page = null, next_attempt_at = null,
    attempts = v.attempts + 1, started_at = coalesce(d.started_at, now()), updated_at = now() where d.id = v.document_id;
  return query
    select v.id, v_lease, d.id, d.storage_path, d.media_type, encode(d.sha256, 'hex'), d.attempts, private.limit_of('pdf_pages')::int,
      array(select p.page_no from public.document_pages p where p.document_id = d.id order by p.page_no)
    from public.documents d where d.id = v.document_id;
end $$;

-- Every worker write starts here: it proves the lease is current, locks the job and renews the lease.
create function private.hold_lease(p_job uuid, p_lease uuid) returns private.jobs
language plpgsql security definer set search_path = '' as $$
declare v private.jobs;
begin
  select * into v from private.jobs j where j.id = p_job for update;
  if not found or v.state <> 'running' or v.lease_token <> p_lease or v.lease_expires_at <= clock_timestamp() then
    raise exception 'lease_lost' using errcode = 'PD409';
  end if;
  update private.jobs set lease_expires_at = clock_timestamp() + make_interval(secs => private.limit_of('job_lease_seconds')) where id = p_job;
  return v;
end $$;

create function public.renew_lease(p_job uuid, p_lease uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hold_lease(p_job, p_lease);
end $$;

create function public.set_job_stage(p_job uuid, p_lease uuid, p_stage public.processing_stage, p_page_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  update public.documents set stage = p_stage, page_count = coalesce(p_page_count, page_count), updated_at = now() where id = v.document_id;
end $$;

-- Saving a page twice replaces it, so a repeated step cannot duplicate output.
create function public.save_page(p_job uuid, p_lease uuid, p_page integer, p_method text, p_extractor text, p_width real, p_height real, p_content jsonb, p_warnings jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  insert into public.document_pages as t (firm_id, workspace_id, document_id, page_no, method, extractor, width, height, content, warnings)
  values (v.firm_id, v.workspace_id, v.document_id, p_page, p_method, p_extractor, p_width, p_height, p_content, p_warnings)
  on conflict (document_id, page_no) do update set method = excluded.method, extractor = excluded.extractor, width = excluded.width,
    height = excluded.height, content = excluded.content, warnings = excluded.warnings;
  update public.documents d set updated_at = now(),
    pages_done = (select count(*) from public.document_pages p where p.document_id = v.document_id) where d.id = v.document_id;
end $$;

-- The saved pages of the document being processed, for the steps that follow extraction.
create function public.load_pages(p_job uuid, p_lease uuid) returns table (page_no integer, content jsonb)
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  return query select p.page_no, p.content from public.document_pages p where p.document_id = v.document_id order by p.page_no;
end $$;

-- Invisible to readers until publish_document points the document at this generation.
create function public.save_chunks(p_job uuid, p_lease uuid, p_chunks jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  insert into public.chunks as t (firm_id, workspace_id, document_id, generation, seq, page_no, line_start, line_end, text)
  select v.firm_id, v.workspace_id, v.document_id, v.generation, c.seq, c.page, c.line_start, c.line_end, c.text
  from jsonb_to_recordset(p_chunks) as c (seq integer, page integer, line_start integer, line_end integer, text text)
  on conflict (document_id, generation, seq) do update set page_no = excluded.page_no, line_start = excluded.line_start,
    line_end = excluded.line_end, text = excluded.text;
end $$;

-- The only place a document becomes Ready. Either all of this happens or none of it does.
create function public.publish_document(p_job uuid, p_lease uuid, p_chunk_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease); v_pages integer; v_saved integer; v_last integer;
begin
  select page_count into v_pages from public.documents where id = v.document_id and stage = 'indexing' for update;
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

create function public.fail_job(p_job uuid, p_lease uuid, p_kind text, p_code text, p_page integer, p_wait_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('permanent', 'transient', 'deferred') then raise exception 'bad_kind' using errcode = '22023'; end if;
  perform private.settle_job(private.hold_lease(p_job, p_lease), p_kind, p_code, p_page, p_wait_seconds);
end $$;

-- The worker ran out of time rather than failing: the job goes back in the queue and the attempt is not counted.
create function public.yield_job(p_job uuid, p_lease uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  update private.jobs set state = 'queued', attempts = v.attempts - 1, lease_token = null, lease_expires_at = null, next_attempt_at = now() where id = v.id;
  update public.documents set status = 'queued', attempts = v.attempts - 1, updated_at = now() where id = v.document_id;
end $$;

-- Manual retry: fresh attempts, finished pages kept. The job row's lock lets only one request win.
create function public.retry_document(p_actor uuid, p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_workspace uuid; v private.jobs;
begin
  select workspace_id into v_workspace from public.documents where id = p_document;
  if not found then raise exception 'not_found' using errcode = 'PD404'; end if;
  if (select a.role from private.require_workspace(p_actor, v_workspace) a) = 'client' then
    raise exception 'forbidden' using errcode = 'PD403';
  end if;
  select * into v from private.jobs where document_id = p_document for update;
  if v.state is distinct from 'failed' then raise exception 'not_failed' using errcode = 'PD409'; end if;
  update private.jobs set state = 'queued', attempts = 0, next_attempt_at = now(), last_error = null,
    deadline_at = now() + make_interval(hours => private.limit_of('job_max_age_hours')::int) where id = v.id;
  update public.documents set status = 'queued', failed_stage = null, error_code = null, error_page = null, attempts = 0,
    next_attempt_at = null, updated_at = now() where id = p_document;
end $$;

revoke all on function
  private.settle_job(private.jobs, text, text, integer, integer), private.hold_lease(uuid, uuid)
from public, anon, authenticated, service_role;
revoke all on function
  public.claim_job(), public.renew_lease(uuid, uuid), public.set_job_stage(uuid, uuid, public.processing_stage, integer),
  public.save_page(uuid, uuid, integer, text, text, real, real, jsonb, jsonb), public.load_pages(uuid, uuid),
  public.save_chunks(uuid, uuid, jsonb), public.publish_document(uuid, uuid, integer),
  public.fail_job(uuid, uuid, text, text, integer, integer), public.yield_job(uuid, uuid), public.retry_document(uuid, uuid)
from public, anon, authenticated;
grant execute on function
  public.claim_job(), public.renew_lease(uuid, uuid), public.set_job_stage(uuid, uuid, public.processing_stage, integer),
  public.save_page(uuid, uuid, integer, text, text, real, real, jsonb, jsonb), public.load_pages(uuid, uuid),
  public.save_chunks(uuid, uuid, jsonb), public.publish_document(uuid, uuid, integer),
  public.fail_job(uuid, uuid, text, text, integer, integer), public.yield_job(uuid, uuid), public.retry_document(uuid, uuid)
to service_role;
