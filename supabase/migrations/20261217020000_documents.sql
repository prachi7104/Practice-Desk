-- Documents, their extracted pages and searchable passages, plus the private tables behind uploads
-- and processing. Users may read; every write goes through functions in the next two migrations.

create type public.document_status as enum ('queued', 'processing', 'ready', 'failed');
create type public.processing_stage as enum ('extraction', 'validation', 'indexing');

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  workspace_id uuid not null,
  filename text not null check (char_length(filename) between 1 and 200 and private.is_plain_text(filename)),
  media_type text not null check (media_type in ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes bigint not null check (size_bytes > 0),
  sha256 bytea not null check (octet_length(sha256) = 32), -- computed by the server from the stored bytes
  storage_path text not null unique,
  uploaded_by uuid references public.profiles (id) on delete set null,
  status public.document_status not null default 'queued',
  stage public.processing_stage,        -- where processing is, or was when it last stopped
  failed_stage public.processing_stage, -- set only while status is 'failed'
  error_code text,                      -- also set while queued for an automatic retry
  error_page integer,
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  page_count integer check (page_count > 0),
  pages_done integer not null default 0,
  index_generation integer not null default 0, -- which set of passages is published; 0 means none
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  ready_at timestamptz,
  unique (workspace_id, sha256),
  unique (firm_id, workspace_id, id), -- target of composite foreign keys
  foreign key (firm_id, workspace_id) references public.workspaces (firm_id, id) on delete cascade,
  check ((status = 'failed') = (failed_stage is not null)),
  check (status <> 'failed' or error_code is not null),
  -- A Ready document is complete by definition.
  check (status <> 'ready' or (ready_at is not null and page_count is not null and pages_done = page_count and index_generation > 0))
);
create index documents_workspace_idx on public.documents (firm_id, workspace_id, created_at desc);
create index documents_uploaded_by_idx on public.documents (uploaded_by);

-- One row per finished page, which is also the checkpoint a resumed job continues from.
-- content is PageContent in src/lib/processing/contract.ts; later extractors add to it by version.
create table public.document_pages (
  firm_id uuid not null,
  workspace_id uuid not null,
  document_id uuid not null,
  page_no integer not null check (page_no > 0),
  method text not null check (method in ('text', 'vision')),
  extractor text not null,
  width real not null check (width > 0),
  height real not null check (height > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  warnings jsonb not null default '[]' check (jsonb_typeof(warnings) = 'array'),
  created_at timestamptz not null default now(),
  primary key (document_id, page_no),
  foreign key (firm_id, workspace_id, document_id) references public.documents (firm_id, workspace_id, id) on delete cascade
);
create index document_pages_tenant_idx on public.document_pages (firm_id, workspace_id, document_id);

-- A passage names the page and lines it came from, so a citation can always be traced back.
create table public.chunks (
  firm_id uuid not null,
  workspace_id uuid not null,
  document_id uuid not null,
  generation integer not null check (generation > 0),
  seq integer not null check (seq > 0),
  page_no integer not null,
  line_start integer not null check (line_start > 0),
  line_end integer not null,
  text text not null check (char_length(text) between 1 and 8000),
  search tsvector generated always as (to_tsvector('english', text)) stored,
  primary key (document_id, generation, seq),
  check (line_end >= line_start),
  foreign key (firm_id, workspace_id, document_id) references public.documents (firm_id, workspace_id, id) on delete cascade,
  foreign key (document_id, page_no) references public.document_pages (document_id, page_no) on delete cascade
);
create index chunks_tenant_idx on public.chunks (firm_id, workspace_id, document_id);
create index chunks_page_idx on public.chunks (document_id, page_no);
create index chunks_search_idx on public.chunks using gin (search);

-- Reads ---------------------------------------------------------------------------------------------
-- Pages and passages are visible only for a Ready document, and only the published set of passages.
create function private.i_can_read_output(p_document uuid, p_generation integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.documents d
    where d.id = p_document and d.status = 'ready'
      and (p_generation is null or d.index_generation = p_generation)
      and private.i_can_access_workspace(d.workspace_id))
$$;
revoke all on function private.i_can_read_output(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function private.i_can_read_output(uuid, integer) to authenticated;

alter table public.documents enable row level security;
alter table public.document_pages enable row level security;
alter table public.chunks enable row level security;
create policy read_accessible on public.documents for select to authenticated
  using (private.i_can_access_workspace(workspace_id));
create policy read_published on public.document_pages for select to authenticated
  using (private.i_can_read_output(document_id, null));
create policy read_published on public.chunks for select to authenticated
  using (private.i_can_read_output(document_id, generation));

revoke all on public.documents, public.document_pages, public.chunks from public, anon, authenticated, service_role;
-- Column by column, so the storage path and the file's hash stay on the server.
grant select (id, firm_id, workspace_id, filename, media_type, size_bytes, uploaded_by, status, stage, failed_stage,
  error_code, error_page, attempts, next_attempt_at, page_count, pages_done, index_generation, created_at, updated_at,
  started_at, ready_at) on public.documents to authenticated;
grant select on public.document_pages, public.chunks to authenticated;

-- Internal tables: in `private`, which the Data API does not expose, with no grants and no policies ---
create type private.upload_state as enum ('reserved', 'finalized', 'rejected', 'expired');
create table private.uploads (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  filename text not null check (char_length(filename) between 1 and 200 and private.is_plain_text(filename)),
  declared_type text not null,
  declared_size bigint not null check (declared_size > 0),
  incoming_path text not null unique,
  state private.upload_state not null default 'reserved',
  expires_at timestamptz not null,
  document_id uuid,
  duplicate boolean,
  rejection text,
  created_at timestamptz not null default now(),
  foreign key (firm_id, workspace_id) references public.workspaces (firm_id, id) on delete cascade,
  foreign key (firm_id, workspace_id, document_id) references public.documents (firm_id, workspace_id, id) on delete cascade,
  check ((state = 'finalized') = (document_id is not null and duplicate is not null)),
  check ((state = 'rejected') = (rejection is not null))
);
create index uploads_active_idx on private.uploads (user_id, workspace_id) where state = 'reserved';
create index uploads_tenant_idx on private.uploads (firm_id, workspace_id, document_id);

create type private.job_state as enum ('queued', 'running', 'retry_wait', 'succeeded', 'failed');
create table private.jobs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  workspace_id uuid not null,
  document_id uuid not null unique, -- one job per document, reused by retries, so never two active
  state private.job_state not null default 'queued',
  attempts integer not null default 0,
  generation integer not null default 1,
  next_attempt_at timestamptz not null default now(),
  deadline_at timestamptz not null, -- no kind of waiting continues past this
  lease_token uuid,
  lease_expires_at timestamptz,
  last_claimed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  foreign key (firm_id, workspace_id, document_id) references public.documents (firm_id, workspace_id, id) on delete cascade,
  check ((state = 'running') = (lease_token is not null and lease_expires_at is not null))
);
create index jobs_waiting_idx on private.jobs (next_attempt_at) where state in ('queued', 'retry_wait');
create index jobs_running_idx on private.jobs (lease_expires_at) where state = 'running';
create index jobs_firm_idx on private.jobs (firm_id, last_claimed_at desc);
create index jobs_tenant_idx on private.jobs (firm_id, workspace_id, document_id);

-- Every stored object that must eventually be removed. No foreign keys: a row has to outlive the
-- practice, upload or document it came from. A row goes only once its object can never come back.
create table private.storage_cleanup (
  path text primary key,
  firm_id uuid not null,
  held_bytes bigint not null check (held_bytes >= 0), -- counted against storage limits until safe
  token_expires_at timestamptz,                       -- null if no upload token was ever issued for it
  blocked_at timestamptz,
  next_attempt_at timestamptz not null,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);
create index storage_cleanup_due_idx on private.storage_cleanup (next_attempt_at);
create index storage_cleanup_firm_idx on private.storage_cleanup (firm_id);

alter table private.uploads enable row level security;
alter table private.jobs enable row level security;
alter table private.storage_cleanup enable row level security;

-- Deleting a document, client or practice queues its file for removal.
create function private.queue_file_removal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.storage_cleanup (path, firm_id, held_bytes, next_attempt_at)
  values (old.storage_path, old.firm_id, old.size_bytes, now()) on conflict (path) do nothing;
  return old;
end $$;
revoke all on function private.queue_file_removal() from public, anon, authenticated, service_role;
create trigger documents_file_removal after delete on public.documents
  for each row execute function private.queue_file_removal();

insert into private.limits (name, value) values
  ('file_bytes', 10485760),          -- must match the bucket's own limit: a token permits this much
  ('pdf_pages', 60),
  ('pdfs_per_workspace', 50),
  ('images_per_workspace', 50),
  ('active_uploads_per_user', 20),
  ('storage_bytes_per_firm', 104857600),
  ('storage_bytes_total', 681574400),
  ('upload_minutes', 30),            -- how long a reservation can be finalized
  ('token_minutes', 120),            -- fixed by Supabase; not configurable there
  ('jobs_running_total', 2),
  ('jobs_running_per_firm', 1),
  ('job_attempts', 3),
  ('job_lease_seconds', 180),
  ('job_max_age_hours', 24);
