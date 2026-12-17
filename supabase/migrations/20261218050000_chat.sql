-- Private workspace/user conversations, and shared cache with no client grants.
create table private.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  unique (firm_id, workspace_id, user_id),
  unique (firm_id, workspace_id, id),
  foreign key (firm_id, workspace_id) references public.workspaces(firm_id, id) on delete cascade
);
create table private.chat_messages (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  workspace_id uuid not null,
  session_id uuid not null,
  document_id uuid,
  snapshot jsonb not null,
  question text not null check (char_length(question) between 1 and 500),
  result jsonb not null check (octet_length(result::text) <= 48000),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (firm_id, workspace_id, session_id) references private.chat_sessions(firm_id, workspace_id, id) on delete cascade
);
create index chat_messages_session_idx on private.chat_messages(session_id, created_at desc, id desc);
create index chat_messages_age_idx on private.chat_messages(created_at, id);

create table private.search_cache (
  firm_id uuid not null,
  workspace_id uuid not null,
  document_id uuid,
  cache_key text not null check (length(cache_key) = 64),
  snapshot jsonb not null,
  evidence jsonb not null check (octet_length(evidence::text) <= 40000),
  answer_key text,
  answer jsonb check (octet_length(answer::text) <= 10000),
  expires_at timestamptz not null default (clock_timestamp() + interval '15 minutes'),
  primary key (firm_id, workspace_id, cache_key),
  foreign key (firm_id, workspace_id) references public.workspaces(firm_id, id) on delete cascade
);
create index search_cache_expiry_idx on private.search_cache(expires_at, workspace_id, cache_key);
alter table private.search_cache enable row level security;
alter table private.chat_sessions enable row level security;
alter table private.chat_messages enable row level security;
revoke all on private.search_cache, private.chat_sessions, private.chat_messages from public, anon, authenticated, service_role;

create function public.chat_read_cache(p_actor uuid, p_workspace uuid, p_document uuid, p_key text, p_answer_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_firm uuid;
  v_snapshot jsonb;
  v_cache private.search_cache;
begin
  select s.firm, s.snapshot into v_firm, v_snapshot from private.chat_scope(p_actor, p_workspace, p_document) s;
  select * into v_cache from private.search_cache c
  where c.firm_id = v_firm and c.workspace_id = p_workspace and c.document_id is not distinct from p_document
    and c.cache_key = encode(sha256(convert_to(p_key || '|' || v_snapshot::text, 'UTF8')), 'hex') and c.snapshot = v_snapshot and c.expires_at > clock_timestamp();
  return jsonb_build_object('snapshot', v_snapshot, 'evidence', v_cache.evidence,
    'answer', case when v_cache.answer_key = p_answer_key then v_cache.answer end);
end $$;

create function public.chat_finish(p_actor uuid, p_workspace uuid, p_document uuid, p_snapshot jsonb,
  p_key text, p_answer_key text, p_question text, p_result jsonb, p_cache_evidence jsonb, p_cache_answer jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_firm uuid;
  v_snapshot jsonb;
  v_session uuid;
  v_message private.chat_messages;
begin
  -- Publication increments this row in the same transaction that installs its generation.
  -- Locking it first avoids persisting or returning an old computation as the current result.
  select a.firm_id into v_firm from private.require_workspace(p_actor, p_workspace) a;
  perform 1 from public.workspaces w where w.id = p_workspace and w.firm_id = v_firm for share;
  v_snapshot := private.chat_snapshot(p_workspace, v_firm, p_document);
  if v_snapshot is null or v_snapshot <> p_snapshot then return null; end if;

  perform pg_advisory_xact_lock(7104, 5); -- short serialized insert/cleanup, shared with scheduled cleanup
  if p_cache_evidence is not null then
    insert into private.search_cache as cached (firm_id, workspace_id, document_id, cache_key, snapshot, evidence, answer_key, answer)
    values (v_firm, p_workspace, p_document, encode(sha256(convert_to(p_key || '|' || p_snapshot::text, 'UTF8')), 'hex'), p_snapshot, p_cache_evidence, p_answer_key, p_cache_answer)
    on conflict (firm_id, workspace_id, cache_key) do update set
      snapshot = excluded.snapshot, evidence = excluded.evidence,
      answer_key = case when excluded.answer is not null or cached.expires_at <= clock_timestamp() then excluded.answer_key else cached.answer_key end,
      answer = case when excluded.answer is not null or cached.expires_at <= clock_timestamp() then excluded.answer else cached.answer end,
      expires_at = case when cached.expires_at <= clock_timestamp() or cached.snapshot <> excluded.snapshot then excluded.expires_at else cached.expires_at end;
    delete from private.search_cache where expires_at <= clock_timestamp();
    delete from private.search_cache where firm_id = v_firm and workspace_id = p_workspace and cache_key in (
      select c.cache_key from private.search_cache c where c.firm_id = v_firm and c.workspace_id = p_workspace
      order by c.expires_at desc, c.cache_key desc offset 200
    );
    delete from private.search_cache c using (
      select firm_id, workspace_id, cache_key from private.search_cache order by expires_at desc, workspace_id desc, cache_key desc offset 600
    ) old where (c.firm_id, c.workspace_id, c.cache_key) = (old.firm_id, old.workspace_id, old.cache_key);
  end if;

  insert into private.chat_sessions (firm_id, workspace_id, user_id) values (v_firm, p_workspace, p_actor)
  on conflict (firm_id, workspace_id, user_id) do update set user_id = excluded.user_id returning id into v_session;
  insert into private.chat_messages (firm_id, workspace_id, session_id, document_id, snapshot, question, result)
  values (v_firm, p_workspace, v_session, p_document, p_snapshot, p_question, p_result) returning * into v_message;
  delete from private.chat_messages where id in (
    select id from private.chat_messages where session_id = v_session order by created_at desc, id desc offset 20
  );
  delete from private.chat_messages where id in (
    select id from private.chat_messages order by created_at desc, id desc offset 1000
  );
  delete from private.chat_sessions s where not exists (select 1 from private.chat_messages m where m.session_id = s.id);
  return jsonb_build_object('id', v_message.id, 'question', v_message.question, 'documentId', p_document,
    'createdAt', v_message.created_at, 'result', v_message.result);
end $$;

create function public.chat_history(p_actor uuid, p_workspace uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_firm uuid;
begin
  select a.firm_id into v_firm from private.require_workspace(p_actor, p_workspace) a;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'question', m.question, 'documentId', m.document_id,
      'createdAt', m.created_at, 'result', case when m.snapshot = private.chat_snapshot(p_workspace, v_firm, m.document_id) then m.result end)
      order by m.created_at, m.id)
    from (
      select m.* from private.chat_sessions s join private.chat_messages m on m.session_id = s.id
        and m.firm_id = s.firm_id and m.workspace_id = s.workspace_id
      where s.firm_id = v_firm and s.workspace_id = p_workspace and s.user_id = p_actor
        and m.created_at > clock_timestamp() - interval '14 days'
      order by m.created_at desc, m.id desc limit 20
    ) m
  ), '[]'::jsonb);
end $$;

create function private.trim_chat() returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7104, 5);
  delete from private.search_cache where expires_at <= clock_timestamp();
  delete from private.chat_messages where created_at < clock_timestamp() - interval '14 days';
  delete from private.chat_sessions s where not exists (select 1 from private.chat_messages m where m.session_id = s.id);
end $$;

select cron.schedule('trim-chat', '*/15 * * * *', $$select private.trim_chat()$$);
revoke all on function private.trim_chat() from public, anon, authenticated, service_role;
revoke all on function public.chat_read_cache(uuid, uuid, uuid, text, text),
  public.chat_finish(uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb),
  public.chat_history(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_read_cache(uuid, uuid, uuid, text, text),
  public.chat_finish(uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb),
  public.chat_history(uuid, uuid) to service_role;
