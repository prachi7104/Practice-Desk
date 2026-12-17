-- Structured output: versioned pages, one extraction and its facts per document, and limits on how much
-- of all this a file can create.
--
-- Everything the worker writes belongs to a generation. Readers see only the generation that
-- documents.index_generation names, so a Ready document can be read again without changing under anyone.

-- Generations -----------------------------------------------------------------------------------------
alter table public.chunks drop constraint chunks_document_id_page_no_fkey;
alter table public.document_pages
  add column generation integer not null default 1 check (generation > 0),
  add column rotation integer not null default 0 check (rotation in (0, 90, 180, 270)), -- clockwise turn applied to the original
  drop constraint document_pages_pkey,
  add primary key (document_id, generation, page_no);
alter table public.document_pages alter column generation drop default;

-- `section` is the heading a passage sits under. It is searched together with the passage's own text.
alter table public.chunks drop column search;
alter table public.chunks
  add column kind text not null default 'text' check (kind in ('text', 'clause', 'rows', 'annotation', 'fact')),
  add column section text check (char_length(section) between 1 and 300),
  add foreign key (document_id, generation, page_no) references public.document_pages (document_id, generation, page_no) on delete cascade;
alter table public.chunks
  add column search tsvector generated always as (to_tsvector('english', coalesce(section, '') || ' ' || text)) stored;
drop index if exists public.chunks_page_idx;
create index chunks_page_idx on public.chunks (document_id, generation, page_no);
create index chunks_search_idx on public.chunks using gin (search);

-- One per document and generation. `data` is Extraction in src/lib/extraction/schema.ts.
create table public.extractions (
  firm_id uuid not null,
  workspace_id uuid not null,
  document_id uuid not null,
  generation integer not null check (generation > 0),
  type text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  primary key (document_id, generation),
  foreign key (firm_id, workspace_id, document_id) references public.documents (firm_id, workspace_id, id) on delete cascade
);
create index extractions_tenant_idx on public.extractions (firm_id, workspace_id, document_id);

-- Who and what a document names, one row per statement, each with the place it was read from.
create table public.facts (
  firm_id uuid not null,
  workspace_id uuid not null,
  document_id uuid not null,
  generation integer not null check (generation > 0),
  seq integer not null check (seq > 0),
  kind text not null check (kind in ('party', 'identifier', 'reference', 'date', 'amount')),
  role text not null,  -- seller, buyer, consignee, manufacturer, registrant, counterparty, or the name of a document field
  name text,           -- the party an identifier belongs to, exactly as printed beside it
  value text not null check (char_length(value) between 1 and 500),
  page_no integer not null,
  line_no integer,
  box jsonb,
  review boolean not null default false,
  primary key (document_id, generation, seq),
  foreign key (firm_id, workspace_id, document_id) references public.documents (firm_id, workspace_id, id) on delete cascade,
  foreign key (document_id, generation, page_no) references public.document_pages (document_id, generation, page_no) on delete cascade
);
create index facts_tenant_idx on public.facts (firm_id, workspace_id, document_id);
create index facts_page_idx on public.facts (document_id, generation, page_no);
create index facts_value_idx on public.facts (workspace_id, lower(value));

alter table public.documents
  add column doc_type text,
  add column review_count integer not null default 0,
  add column refreshing boolean not null default false; -- Ready, and being read again
grant select (doc_type, review_count, refreshing) on public.documents to authenticated;

-- The job keeps its own progress, because a document that is already Ready must not show it.
alter table private.jobs add column stage public.processing_stage, add column page_count integer;

alter table public.extractions enable row level security;
alter table public.facts enable row level security;
create policy read_published on public.extractions for select to authenticated using (private.i_can_read_output(document_id, generation));
create policy read_published on public.facts for select to authenticated using (private.i_can_read_output(document_id, generation));
drop policy read_published on public.document_pages;
create policy read_published on public.document_pages for select to authenticated using (private.i_can_read_output(document_id, generation));
revoke all on public.extractions, public.facts from public, anon, authenticated, service_role;
grant select on public.extractions, public.facts to authenticated;

-- Limits on output ------------------------------------------------------------------------------------
-- `bytes` estimates what a row costs on disk, including its search vector and index entries. Postgres
-- works it out itself, so no writer can understate it. The weights come from measurement; see the LLD.
alter table public.document_pages add column bytes integer generated always as (octet_length(content::text) + octet_length(warnings::text) + 200) stored;
alter table public.chunks add column bytes integer generated always as (octet_length(text) * 3 + coalesce(octet_length(section), 0) * 3 + 300) stored;
alter table public.extractions add column bytes integer generated always as (octet_length(data::text) + 200) stored;
alter table public.facts add column bytes integer generated always as (octet_length(value) * 2 + coalesce(octet_length(name), 0) + 500) stored;

insert into private.limits (name, value) values
  ('page_characters', 50000),
  ('page_lines', 2000),
  ('page_bytes', 262144),
  ('passages_per_document', 2000),
  ('facts_per_document', 1000),
  ('output_bytes_per_document', 8388608),
  ('output_bytes_per_firm', 33554432),
  ('output_bytes_total', 157286400),
  ('output_days', 7); -- how long a failed document keeps its finished pages, and an upload its stored answer

create table private.output_usage (
  document_id uuid primary key references public.documents (id) on delete cascade,
  firm_id uuid not null references public.firms (id) on delete cascade,
  bytes bigint not null check (bytes >= 0)
);
create index output_usage_firm_idx on private.output_usage (firm_id);
alter table private.output_usage enable row level security;

-- Counts everything stored for a document, every generation included, and refuses to go over a limit.
-- Called after the rows are written: raising here undoes them. The lock makes documents take turns, so two
-- cannot both use the last of the room.
create function private.charge_output(p_firm uuid, p_document uuid, p_enforce boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_bytes bigint;
begin
  perform pg_advisory_xact_lock(7104, 3);
  select coalesce((select sum(bytes) from public.document_pages where document_id = p_document), 0)
       + coalesce((select sum(bytes) from public.chunks where document_id = p_document), 0)
       + coalesce((select sum(bytes) from public.facts where document_id = p_document), 0)
       + coalesce((select sum(bytes) from public.extractions where document_id = p_document), 0) into v_bytes;
  insert into private.output_usage as u (document_id, firm_id, bytes) values (p_document, p_firm, v_bytes)
  on conflict (document_id) do update set bytes = excluded.bytes;
  if not p_enforce then return; end if;
  if v_bytes > private.limit_of('output_bytes_per_document', p_firm) then
    raise exception 'output_too_large' using errcode = 'PD413';
  end if;
  if (select sum(bytes) from private.output_usage where firm_id = p_firm) > private.limit_of('output_bytes_per_firm', p_firm) then
    raise exception 'firm_output_full' using errcode = 'PD413';
  end if;
  if (select sum(bytes) from private.output_usage) > private.limit_of('output_bytes_total') then
    raise exception 'app_output_full' using errcode = 'PD413';
  end if;
end $$;

-- Removes every generation except the published one.
create function private.drop_unpublished(p_firm uuid, p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_published integer;
begin
  select index_generation into v_published from public.documents where id = p_document;
  delete from public.extractions where document_id = p_document and generation <> v_published;
  delete from public.facts where document_id = p_document and generation <> v_published;
  delete from public.chunks where document_id = p_document and generation <> v_published;
  delete from public.document_pages where document_id = p_document and generation <> v_published;
  perform private.charge_output(p_firm, p_document, false);
end $$;

-- Worker functions ------------------------------------------------------------------------------------
-- A document that is already published stays Ready, and keeps its output, whatever happens to its job.
create or replace function private.settle_job(p_job private.jobs, p_kind text, p_code text, p_page integer, p_wait_seconds integer) returns void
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
    failed_stage = case when v_fail then coalesce(p_job.stage, 'extraction') end,
    error_code = v_code, error_page = p_page, attempts = v_attempts, updated_at = now(),
    next_attempt_at = case when v_fail then null else now() + make_interval(secs => v_wait) end
  where d.id = p_job.document_id and d.index_generation = 0;
  update public.documents d set refreshing = not v_fail, error_code = case when v_fail then v_code end,
    error_page = case when v_fail then p_page end, updated_at = now()
  where d.id = p_job.document_id and d.index_generation > 0;
  -- A file refused for its size must not keep the room it took.
  if v_fail and p_code in ('output_too_large', 'firm_output_full', 'app_output_full') then
    perform private.drop_unpublished(p_job.firm_id, p_job.document_id);
  end if;
end $$;

drop function public.claim_job();
create function public.claim_job(p_page_version integer)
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

  update private.jobs j set state = 'running', attempts = j.attempts + 1, lease_token = v_lease, last_claimed_at = clock_timestamp(), stage = 'extraction',
    lease_expires_at = clock_timestamp() + make_interval(secs => private.limit_of('job_lease_seconds')) where j.id = v.id;
  update public.documents d set status = 'processing', stage = 'extraction', error_code = null, error_page = null, next_attempt_at = null,
    attempts = v.attempts + 1, started_at = coalesce(d.started_at, now()), updated_at = now() where d.id = v.document_id and d.index_generation = 0;
  -- Pages saved in an older format are not offered as finished, so the worker reads and replaces them.
  return query
    select v.id, v_lease, d.id, d.storage_path, d.media_type, encode(d.sha256, 'hex'), v.attempts + 1, private.limit_of('pdf_pages')::int,
      array(select p.page_no from public.document_pages p
            where p.document_id = d.id and p.generation = v.generation and (p.content ->> 'version')::int = p_page_version order by p.page_no)
    from public.documents d where d.id = v.document_id;
end $$;

create or replace function public.set_job_stage(p_job uuid, p_lease uuid, p_stage public.processing_stage, p_page_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  update private.jobs set stage = p_stage, page_count = coalesce(p_page_count, page_count) where id = v.id;
  update public.documents set stage = p_stage, page_count = coalesce(p_page_count, page_count), updated_at = now()
  where id = v.document_id and index_generation = 0;
end $$;

-- Saving a page twice replaces it, so a repeated step cannot duplicate output.
drop function public.save_page(uuid, uuid, integer, text, text, real, real, jsonb, jsonb);
create function public.save_page(p_job uuid, p_lease uuid, p_page integer, p_method text, p_extractor text, p_width real, p_height real, p_rotation integer, p_content jsonb, p_warnings jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  if jsonb_array_length(p_content -> 'lines') > private.limit_of('page_lines', v.firm_id)
     or octet_length(p_content::text) > private.limit_of('page_bytes', v.firm_id)
     or (select coalesce(sum(char_length(l ->> 'text')), 0) from jsonb_array_elements(p_content -> 'lines') l) > private.limit_of('page_characters', v.firm_id) then
    raise exception 'output_too_large' using errcode = 'PD413';
  end if;
  insert into public.document_pages as t (firm_id, workspace_id, document_id, generation, page_no, method, extractor, width, height, rotation, content, warnings)
  values (v.firm_id, v.workspace_id, v.document_id, v.generation, p_page, p_method, p_extractor, p_width, p_height, p_rotation, p_content, p_warnings)
  on conflict (document_id, generation, page_no) do update set method = excluded.method, extractor = excluded.extractor, width = excluded.width,
    height = excluded.height, rotation = excluded.rotation, content = excluded.content, warnings = excluded.warnings;
  update public.documents d set updated_at = now(),
    pages_done = (select count(*) from public.document_pages p where p.document_id = v.document_id and p.generation = v.generation)
  where d.id = v.document_id and d.index_generation = 0;
  perform private.charge_output(v.firm_id, v.document_id, true);
end $$;

drop function public.load_pages(uuid, uuid);
create function public.load_pages(p_job uuid, p_lease uuid)
returns table (page_no integer, method text, extractor text, width real, height real, rotation integer, content jsonb, warnings jsonb)
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  return query select p.page_no, p.method, p.extractor, p.width, p.height, p.rotation, p.content, p.warnings
    from public.document_pages p where p.document_id = v.document_id and p.generation = v.generation order by p.page_no;
end $$;

-- The document's structured data and facts. Replaces whatever an interrupted attempt left.
create function public.save_extraction(p_job uuid, p_lease uuid, p_type text, p_data jsonb, p_facts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  if jsonb_array_length(p_facts) > private.limit_of('facts_per_document', v.firm_id) then
    raise exception 'output_too_large' using errcode = 'PD413';
  end if;
  insert into public.extractions as t (firm_id, workspace_id, document_id, generation, type, data)
  values (v.firm_id, v.workspace_id, v.document_id, v.generation, p_type, p_data)
  on conflict (document_id, generation) do update set type = excluded.type, data = excluded.data;
  delete from public.facts where document_id = v.document_id and generation = v.generation;
  insert into public.facts (firm_id, workspace_id, document_id, generation, seq, kind, role, name, value, page_no, line_no, box, review)
  select v.firm_id, v.workspace_id, v.document_id, v.generation, f.seq, f.kind, f.role, f.name, f.value, f.page, f.line, f.box, f.review
  from jsonb_to_recordset(p_facts) as f (seq integer, kind text, role text, name text, value text, page integer, line integer, box jsonb, review boolean);
  perform private.charge_output(v.firm_id, v.document_id, true);
end $$;

-- Invisible to readers until publish_document points the document at this generation.
create or replace function public.save_chunks(p_job uuid, p_lease uuid, p_chunks jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  if (select max(c.seq) from jsonb_to_recordset(p_chunks) as c (seq integer)) > private.limit_of('passages_per_document', v.firm_id) then
    raise exception 'output_too_large' using errcode = 'PD413';
  end if;
  insert into public.chunks as t (firm_id, workspace_id, document_id, generation, seq, page_no, line_start, line_end, kind, section, text)
  select v.firm_id, v.workspace_id, v.document_id, v.generation, c.seq, c.page, c.line_start, c.line_end, c.kind, c.section, c.text
  from jsonb_to_recordset(p_chunks) as c (seq integer, page integer, line_start integer, line_end integer, kind text, section text, text text)
  on conflict (document_id, generation, seq) do update set page_no = excluded.page_no, line_start = excluded.line_start,
    line_end = excluded.line_end, kind = excluded.kind, section = excluded.section, text = excluded.text;
  perform private.charge_output(v.firm_id, v.document_id, true);
end $$;

-- The only place output becomes visible. Pages, extraction, facts and passages all change together, or not at all.
drop function public.publish_document(uuid, uuid, integer);
create function public.publish_document(p_job uuid, p_lease uuid, p_chunk_count integer, p_fact_count integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease); v_saved integer; v_last integer; v_type text; v_review integer;
begin
  perform 1 from public.documents where id = v.document_id for no key update;
  select count(*), max(page_no) into v_saved, v_last from public.document_pages where document_id = v.document_id and generation = v.generation;
  if v.stage is distinct from 'indexing' or v.page_count is null or v_saved <> v.page_count or v_last <> v.page_count then
    raise exception 'incomplete_pages' using errcode = 'PD409';
  end if;
  select e.type, jsonb_array_length(e.data -> 'warnings') into v_type, v_review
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

create or replace function public.yield_job(p_job uuid, p_lease uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.jobs := private.hold_lease(p_job, p_lease);
begin
  update private.jobs set state = 'queued', attempts = v.attempts - 1, lease_token = null, lease_expires_at = null, next_attempt_at = now() where id = v.id;
  update public.documents set status = 'queued', attempts = v.attempts - 1, updated_at = now() where id = v.document_id and index_generation = 0;
end $$;

-- Staff can retry a failed document, or have a Ready one read again, for example after the reader improves.
-- Reading again writes a new generation beside the published one. The job row's lock lets one request win.
create or replace function public.retry_document(p_actor uuid, p_document uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_workspace uuid; v_published integer; v private.jobs;
begin
  select workspace_id into v_workspace from public.documents where id = p_document;
  if not found then raise exception 'not_found' using errcode = 'PD404'; end if;
  if (select a.role from private.require_workspace(p_actor, v_workspace) a) = 'client' then
    raise exception 'forbidden' using errcode = 'PD403';
  end if;
  select * into v from private.jobs where document_id = p_document for update;
  if v.state is null or v.state not in ('failed', 'succeeded') then raise exception 'not_finished' using errcode = 'PD409'; end if;
  select index_generation into v_published from public.documents where id = p_document;
  update private.jobs set state = 'queued', attempts = 0, next_attempt_at = now(), last_error = null, generation = greatest(v.generation, v_published + 1),
    deadline_at = now() + make_interval(hours => private.limit_of('job_max_age_hours')::int) where id = v.id;
  update public.documents set status = 'queued', failed_stage = null, error_code = null, error_page = null, attempts = 0,
    next_attempt_at = null, updated_at = now() where id = p_document and index_generation = 0;
  update public.documents set refreshing = true, error_code = null, error_page = null, updated_at = now() where id = p_document and index_generation > 0;
end $$;

-- What the server needs to draw one page for someone who may see it.
create function public.get_page_source(p_actor uuid, p_document uuid, p_page integer)
returns table (path text, media_type text, rotation integer)
language plpgsql security definer set search_path = '' as $$
declare v public.documents;
begin
  select * into v from public.documents where id = p_document;
  if not found then raise exception 'not_found' using errcode = 'PD404'; end if;
  perform private.require_workspace(p_actor, v.workspace_id);
  if p_page < 1 or p_page > coalesce(v.page_count, 1) then raise exception 'not_found' using errcode = 'PD404'; end if;
  return query select v.storage_path, v.media_type, coalesce((select p.rotation from public.document_pages p
    where p.document_id = v.id and p.generation = v.index_generation and p.page_no = p_page), 0);
end $$;

-- Upload fixes ----------------------------------------------------------------------------------------
-- Every other function locks an upload before its cleanup row. This one did the reverse, so the two could
-- deadlock when a reservation was finalized at the moment it expired. A busy upload is now left for later.
create or replace function public.claim_cleanup(p_limit integer) returns table (path text, action text)
language plpgsql security definer set search_path = '' as $$
declare v_path text; v_upload private.uploads; v private.storage_cleanup;
begin
  for v_path in
    select c.path from private.storage_cleanup c where c.next_attempt_at <= now() order by c.next_attempt_at limit p_limit
  loop
    v_upload := null;
    if exists (select 1 from private.uploads u where v_path in (u.incoming_path, u.staged_path)) then
      select * into v_upload from private.uploads u where v_path in (u.incoming_path, u.staged_path) for update skip locked;
      if not found then continue; end if;
    end if;
    select * into v from private.storage_cleanup c where c.path = v_path and c.next_attempt_at <= now()
      and not exists (select 1 from public.documents d where d.storage_path = c.path) for update skip locked;
    if not found then continue; end if;
    -- Retries back off to once an hour. The row stays until the object is really gone.
    update private.storage_cleanup c
    set attempts = c.attempts + 1, next_attempt_at = now() + least(interval '1 hour', interval '2 minutes' * power(2, least(c.attempts, 10)))
    where c.path = v_path;
    if v_upload.state = 'reserved' and v_upload.incoming_path = v_path then
      update private.uploads set state = 'expired' where id = v_upload.id;
    end if;
    path := v_path;
    action := case when v.token_expires_at + interval '1 hour' > now() then 'block' else 'delete' end;
    return next;
  end loop;
end $$;

-- Once a day: forget finished uploads whose files are gone, and checkpoints of documents that failed a
-- week ago. Until then a repeated finalize still gets its stored answer, and Retry keeps finished pages.
create function private.trim_finished() returns void
language plpgsql security definer set search_path = '' as $$
declare v_before timestamptz := now() - make_interval(days => private.limit_of('output_days')::int); v record;
begin
  delete from private.uploads u where u.state <> 'reserved' and u.created_at < v_before
    and not exists (select 1 from private.storage_cleanup c where c.path in (u.incoming_path, u.staged_path));
  for v in
    select d.id, d.firm_id from public.documents d join private.jobs j on j.document_id = d.id
    where j.state = 'failed' and d.updated_at < v_before
      and exists (select 1 from public.document_pages p where p.document_id = d.id and p.generation <> d.index_generation)
    for update of j skip locked
  loop
    perform private.drop_unpublished(v.firm_id, v.id);
  end loop;
end $$;
select cron.schedule('trim-finished', '37 3 * * *', 'select private.trim_finished()');

revoke all on function private.charge_output(uuid, uuid, boolean), private.drop_unpublished(uuid, uuid), private.trim_finished()
from public, anon, authenticated, service_role;
revoke all on function
  public.claim_job(integer), public.save_page(uuid, uuid, integer, text, text, real, real, integer, jsonb, jsonb), public.load_pages(uuid, uuid),
  public.save_extraction(uuid, uuid, text, jsonb, jsonb), public.publish_document(uuid, uuid, integer, integer), public.get_page_source(uuid, uuid, integer)
from public, anon, authenticated;
grant execute on function
  public.claim_job(integer), public.save_page(uuid, uuid, integer, text, text, real, real, integer, jsonb, jsonb), public.load_pages(uuid, uuid),
  public.save_extraction(uuid, uuid, text, jsonb, jsonb), public.publish_document(uuid, uuid, integer, integer), public.get_page_source(uuid, uuid, integer)
to service_role;
