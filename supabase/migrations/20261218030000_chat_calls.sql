-- Questions asked in chat count against the same model budget as reading documents. Documents may not use
-- the part kept for chat (model_calls_kept_for_chat), and chat may use all of what is left of the day.

alter table private.model_calls add column user_id uuid; -- who asked, for chat; no foreign key, like firm_id

insert into private.limits (name, value) values
  ('chat_calls_per_user_per_day', 40),
  ('chat_calls_per_firm_per_day', 100);

-- Returns a call id, or why not and how long to wait: model_busy (a rate limit or the provider asked for a
-- pause), model_quota (the day's calls are used up), user_quota or firm_quota. The caller must already be
-- able to open the workspace; this checks again and answers not_found otherwise. Report the outcome with
-- finish_model_call, as the worker does.
create function public.reserve_chat_call(p_actor uuid, p_workspace uuid, p_model text)
returns table (call_id uuid, reason text, wait_seconds integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_firm uuid := (select a.firm_id from private.require_workspace(p_actor, p_workspace) a);
  v_day timestamptz := private.model_day_start();
  v_until timestamptz; v_reason text; v_id uuid;
begin
  if p_model is null or char_length(p_model) not between 1 and 100 then raise exception 'bad_model' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(7104, 4); -- the same lock as reserve_model_call, so the two cannot overshoot together
  select max(c.retry_at) into v_until from private.model_calls c where c.model = p_model and c.retry_at > now();
  if v_until is not null then
    v_reason := 'model_busy';
  elsif (select count(*) from private.model_calls c where c.created_at >= v_day) >= private.limit_of('model_calls_per_day') then
    v_reason := 'model_quota'; v_until := v_day + interval '1 day';
  elsif (select count(*) from private.model_calls c where c.created_at >= v_day and c.purpose = 'chat' and c.user_id = p_actor)
     >= private.limit_of('chat_calls_per_user_per_day', v_firm) then
    v_reason := 'user_quota'; v_until := v_day + interval '1 day';
  elsif (select count(*) from private.model_calls c where c.created_at >= v_day and c.purpose = 'chat' and c.firm_id = v_firm)
     >= private.limit_of('chat_calls_per_firm_per_day', v_firm) then
    v_reason := 'firm_quota'; v_until := v_day + interval '1 day';
  elsif (select count(*) from private.model_calls c where c.created_at > now() - interval '1 minute') >= private.limit_of('model_calls_per_minute') then
    v_reason := 'model_busy';
    select min(c.created_at) + interval '1 minute' into v_until from private.model_calls c where c.created_at > now() - interval '1 minute';
  end if;
  if v_reason is not null then
    return query select null::uuid, v_reason, ceil(extract(epoch from v_until - now()) + 1)::integer; return;
  end if;
  insert into private.model_calls (firm_id, user_id, purpose, model) values (v_firm, p_actor, 'chat', p_model) returning id into v_id;
  return query select v_id, null::text, null::integer;
end $$;

revoke all on function public.reserve_chat_call(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_chat_call(uuid, uuid, text) to service_role;
