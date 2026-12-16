-- Once a minute, wake the worker if there is something for it to do.
--
-- `npm run scheduler:configure` stores the worker's address and secret in Vault. Until then this does
-- nothing, so a new or local database never calls anyone.

create function private.work_is_due() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.storage_cleanup where next_attempt_at <= now())
    or exists (select 1 from private.jobs where state = 'running' and lease_expires_at <= now())
    or exists (select 1 from private.jobs where state in ('queued', 'retry_wait') and deadline_at <= now())
    or ((select count(*) from private.jobs where state = 'running') < private.limit_of('jobs_running_total') and exists (
      select 1 from private.jobs j
      where j.state in ('queued', 'retry_wait') and j.next_attempt_at <= now()
        and (select count(*) from private.jobs r where r.firm_id = j.firm_id and r.state = 'running') < private.limit_of('jobs_running_per_firm', j.firm_id)))
$$;

-- pg_net keeps each request, headers included, in a table until it is sent. So the secret never goes in
-- one: the request carries a signature of the current time, which the worker accepts for five minutes.
create function private.dispatch_worker() returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_time text := floor(extract(epoch from clock_timestamp()))::bigint::text; v_request bigint;
begin
  if not private.work_is_due() then return null; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'worker_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'job_runner_secret';
  if v_url is null or v_secret is null then return null; end if;
  select net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Worker-Time', v_time,
      'X-Worker-Signature', encode(extensions.hmac('run:' || v_time, v_secret, 'sha256'), 'hex')),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000) into v_request;
  return v_request;
end $$;
revoke all on function private.work_is_due(), private.dispatch_worker() from public, anon, authenticated, service_role;

select cron.schedule('process-documents', '* * * * *', 'select private.dispatch_worker()');
-- pg_cron keeps a row per run for ever; a week is enough to investigate a problem.
select cron.schedule('trim-scheduler-history', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
