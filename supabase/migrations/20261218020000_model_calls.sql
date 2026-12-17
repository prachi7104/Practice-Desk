-- Every request to a model provider is recorded before it is sent, so failed, timed-out and abandoned calls
-- count too, and parallel workers cannot together go over a limit. The numbers below are this app's own.
-- They are set well under the quota the provider shows for this project, which can change without notice.

create table private.model_calls (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null, -- no foreign keys: deleting a practice does not give its calls back
  document_id uuid,
  page_no integer,
  purpose text not null check (purpose in ('page', 'fields', 'chat')),
  model text not null,
  outcome text,          -- null while running, or if the worker died before reporting
  http_status integer,
  tokens_in integer,
  tokens_out integer,
  ms integer,
  retry_at timestamptz,  -- nobody calls this model again before then
  created_at timestamptz not null default now()
);
create index model_calls_time_idx on private.model_calls (created_at desc);
create index model_calls_document_idx on private.model_calls (document_id, created_at desc);
alter table private.model_calls enable row level security;

insert into private.limits (name, value) values
  ('model_calls_per_minute', 10),
  ('model_calls_per_day', 300),
  ('model_calls_kept_for_chat', 120),  -- part of the daily number that documents cannot use
  ('model_calls_per_firm_per_day', 90),
  ('model_calls_per_page', 4),         -- per document and day, on average, plus a few to start with
  ('model_calls_days_kept', 35);

-- The provider's day starts at midnight Pacific time.
create function private.model_day_start() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
$$;

-- Returns a call id, or why not and how long to wait. `failures` is how many calls in a row have failed for
-- this document, so the worker can wait longer each time.
create function public.reserve_model_call(p_job uuid, p_lease uuid, p_purpose text, p_model text, p_page integer)
returns table (call_id uuid, reason text, wait_seconds integer, failures integer)
language plpgsql security definer set search_path = '' as $$
declare
  v private.jobs := private.hold_lease(p_job, p_lease);
  v_day timestamptz := private.model_day_start();
  v_until timestamptz; v_reason text; v_failures integer; v_id uuid;
begin
  if p_purpose not in ('page', 'fields') then raise exception 'bad_purpose' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(7104, 4);
  select count(*) into v_failures from private.model_calls c where c.document_id = v.document_id and c.outcome is distinct from 'ok'
    and c.created_at > coalesce((select max(o.created_at) from private.model_calls o where o.document_id = v.document_id and o.outcome = 'ok'), '-infinity');

  select max(c.retry_at) into v_until from private.model_calls c where c.model = p_model and c.retry_at > now();
  if v_until is not null then
    v_reason := 'model_busy';
  elsif (select count(*) from private.model_calls c where c.document_id = v.document_id and c.created_at >= v_day)
     >= private.limit_of('model_calls_per_page') * (coalesce(v.page_count, 1) + 2) then
    return query select null::uuid, 'model_gave_up', null::integer, v_failures; return;
  elsif (select count(*) from private.model_calls c where c.created_at >= v_day) >= private.limit_of('model_calls_per_day')
     or (select count(*) from private.model_calls c where c.created_at >= v_day and c.purpose <> 'chat')
        >= private.limit_of('model_calls_per_day') - private.limit_of('model_calls_kept_for_chat') then
    v_reason := 'model_quota'; v_until := v_day + interval '1 day';
  elsif (select count(*) from private.model_calls c where c.created_at >= v_day and c.firm_id = v.firm_id and c.purpose <> 'chat')
     >= private.limit_of('model_calls_per_firm_per_day', v.firm_id) then
    v_reason := 'firm_quota'; v_until := v_day + interval '1 day';
  elsif (select count(*) from private.model_calls c where c.created_at > now() - interval '1 minute') >= private.limit_of('model_calls_per_minute') then
    v_reason := 'model_busy';
    select min(c.created_at) + interval '1 minute' into v_until from private.model_calls c where c.created_at > now() - interval '1 minute';
  end if;
  if v_reason is not null then
    -- Spread out, so everything that is waiting does not come back in the same second.
    return query select null::uuid, v_reason, ceil(extract(epoch from v_until - now()) + random() * 20 + 1)::integer, v_failures; return;
  end if;
  insert into private.model_calls (firm_id, document_id, page_no, purpose, model)
  values (v.firm_id, v.document_id, p_page, p_purpose, p_model) returning id into v_id;
  return query select v_id, null::text, null::integer, v_failures;
end $$;

create function public.finish_model_call(p_call uuid, p_outcome text, p_status integer, p_tokens_in integer, p_tokens_out integer, p_ms integer, p_retry_seconds integer)
returns void language sql security definer set search_path = '' as $$
  update private.model_calls set outcome = p_outcome, http_status = p_status, tokens_in = p_tokens_in, tokens_out = p_tokens_out, ms = p_ms,
    -- `least` ignores nulls, so without the case an ordinary call would pause the model for a day.
    retry_at = case when p_retry_seconds > 0 then now() + make_interval(secs => least(p_retry_seconds, 86400)) end where id = p_call and outcome is null
$$;

select cron.schedule('trim-model-calls', '47 3 * * *',
  $$delete from private.model_calls where created_at < now() - make_interval(days => private.limit_of('model_calls_days_kept')::int)$$);

revoke all on function private.model_day_start() from public, anon, authenticated, service_role;
revoke all on function public.reserve_model_call(uuid, uuid, text, text, integer), public.finish_model_call(uuid, text, integer, integer, integer, integer, integer)
from public, anon, authenticated;
grant execute on function public.reserve_model_call(uuid, uuid, text, text, integer), public.finish_model_call(uuid, text, integer, integer, integer, integer, integer)
to service_role;
