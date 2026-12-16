-- Fixes from the independent review: misleading names, missing limits, and invites that outlive
-- their creator's authority. "create or replace" keeps existing grants.

-- Names -------------------------------------------------------------------------------------------
-- Refuses control characters, text-direction overrides and other invisible characters, and text
-- with nothing visible in it. Zero-width joiners stay allowed: Indian scripts need them.
-- src/lib/text.ts applies the same rule first, to give a useful message.
create function private.is_plain_text(p_text text) returns boolean
language sql immutable security definer set search_path = '' as $$
  select p_text !~ '[\u0001-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\U000E0000-\U000E007F]'
     and regexp_replace(p_text, '[\s\u00A0\u034F\u115F\u1160\u1680\u2000-\u200A\u200C\u200D\u202F\u205F\u2800\u3000\u3164\uFFA0]', '', 'g') <> ''
$$;
revoke all on function private.is_plain_text(text) from public, anon, authenticated, service_role;

alter table public.firms add constraint firms_name_plain check (private.is_plain_text(name));
alter table public.workspaces add constraint workspaces_name_plain check (private.is_plain_text(name));

-- Display names come straight from sign-up, which does not pass through the app. Clean, don't fail.
create or replace function private.sync_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  if v_name = '' or not private.is_plain_text(v_name) then
    v_name := split_part(coalesce(new.email, ''), '@', 1);
  end if;
  if v_name = '' or not private.is_plain_text(v_name) then v_name := 'Member'; end if;
  insert into public.profiles (id, email, display_name)
  values (new.id, coalesce(new.email, ''), left(v_name, 80))
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

-- Limits ------------------------------------------------------------------------------------------
-- Change a value here to change it everywhere. firm_limits overrides one value for one practice.
create table private.limits (
  name text primary key,
  value bigint not null check (value >= 0)
);
create table private.firm_limits (
  firm_id uuid not null references public.firms (id) on delete cascade,
  name text not null references private.limits (name),
  value bigint not null check (value >= 0),
  primary key (firm_id, name)
);
alter table private.limits enable row level security;
alter table private.firm_limits enable row level security;

insert into private.limits (name, value) values
  ('firms_per_user', 5),
  ('workspaces_per_firm', 20),
  ('open_invites_per_firm', 30);

create function private.limit_of(p_name text, p_firm uuid default null) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint;
begin
  select coalesce((select f.value from private.firm_limits f where f.firm_id = p_firm and f.name = p_name), l.value)
  into strict v from private.limits l where l.name = p_name;
  return v;
end $$;
revoke all on function private.limit_of(text, uuid) from public, anon, authenticated, service_role;

-- Each function locks the row that owns the count, so parallel requests cannot all see room.
create or replace function public.create_firm(p_actor uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_firm uuid;
begin
  perform 1 from public.profiles where id = p_actor for no key update;
  if (select count(*) from public.firm_memberships where user_id = p_actor and role = 'owner') >= private.limit_of('firms_per_user') then
    raise exception 'limit_firms' using errcode = 'PD409';
  end if;
  insert into public.firms (name, created_by) values (btrim(p_name), p_actor) returning id into v_firm;
  insert into public.firm_memberships (firm_id, user_id, role) values (v_firm, p_actor, 'owner');
  return v_firm;
end $$;

create or replace function public.create_workspace(p_actor uuid, p_firm uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_workspace uuid;
begin
  perform private.require_manager(p_actor, p_firm);
  perform 1 from public.firms where id = p_firm for no key update;
  if (select count(*) from public.workspaces where firm_id = p_firm) >= private.limit_of('workspaces_per_firm', p_firm) then
    raise exception 'limit_workspaces' using errcode = 'PD409';
  end if;
  insert into public.workspaces (firm_id, name, created_by) values (p_firm, btrim(p_name), p_actor)
  returning id into v_workspace;
  return v_workspace;
end $$;

-- Invites -----------------------------------------------------------------------------------------
create or replace function public.create_invite(p_actor uuid, p_firm uuid, p_role public.member_role, p_workspace uuid, p_token_hash_hex text)
returns table (id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_actor public.member_role;
begin
  v_actor := private.require_manager(p_actor, p_firm);
  if p_role = 'owner' or (p_role = 'admin' and v_actor <> 'owner') then
    raise exception 'forbidden' using errcode = 'PD403';
  end if;
  if p_workspace is not null and not exists (
    select 1 from public.workspaces w where w.id = p_workspace and w.firm_id = p_firm) then
    raise exception 'workspace_not_found' using errcode = 'PD404';
  end if;
  perform 1 from public.firms f where f.id = p_firm for no key update;
  if (select count(*) from public.invites i
      where i.firm_id = p_firm and i.used_at is null and i.revoked_at is null and i.expires_at > now())
     >= private.limit_of('open_invites_per_firm', p_firm) then
    raise exception 'limit_invites' using errcode = 'PD409';
  end if;
  return query
    insert into public.invites as i (firm_id, workspace_id, role, token_hash, created_by)
    values (p_firm, p_workspace, p_role, decode(p_token_hash_hex, 'hex'), p_actor)
    returning i.id, i.expires_at;
end $$;

-- Losing the manager role withdraws that person's unused invites for good. The membership lock makes
-- this safe against an invite being created at the same moment: create_invite holds it in share mode.
create or replace function public.set_member_role(p_actor uuid, p_firm uuid, p_user uuid, p_role public.member_role) returns void
language plpgsql security definer set search_path = '' as $$
declare v_target public.member_role;
begin
  if private.require_manager(p_actor, p_firm) <> 'owner' or p_role = 'owner' then
    raise exception 'forbidden' using errcode = 'PD403';
  end if;
  -- Only the owner gets here, and the owner's own role is fixed. Checked before taking a second lock.
  if p_user = p_actor then raise exception 'forbidden' using errcode = 'PD403'; end if;
  select role into v_target from public.firm_memberships where firm_id = p_firm and user_id = p_user for update;
  if v_target is null then raise exception 'member_not_found' using errcode = 'PD404'; end if;
  if v_target = 'owner' then raise exception 'forbidden' using errcode = 'PD403'; end if;
  if v_target = p_role then return; end if;
  -- Assignments made for the old role must not carry over, or come back after a later demotion.
  delete from public.workspace_memberships where firm_id = p_firm and user_id = p_user;
  update public.firm_memberships set role = p_role where firm_id = p_firm and user_id = p_user;
  if v_target = 'admin' then
    update public.invites set revoked_at = now()
    where firm_id = p_firm and created_by = p_user and used_at is null and revoked_at is null;
  end if;
end $$;

-- People demoted before this migration.
update public.invites i set revoked_at = now()
where i.used_at is null and i.revoked_at is null and not exists (
  select 1 from public.firm_memberships m
  where m.firm_id = i.firm_id and m.user_id = i.created_by and m.role in ('owner', 'admin'));

-- Same behaviour as before, but it now locks the creator's membership before the invite. That is the
-- order set_member_role uses, so the two cannot deadlock.
create or replace function public.redeem_invite(p_actor uuid, p_token_hash_hex text)
returns table (firm_id uuid, workspace_id uuid, role public.member_role)
language plpgsql security definer set search_path = '' as $$
declare v public.invites; v_creator public.member_role; v_existing public.member_role;
begin
  select * into v from public.invites i where i.token_hash = decode(p_token_hash_hex, 'hex');
  if not found then raise exception 'invite_invalid' using errcode = 'PD404'; end if;
  select m.role into v_creator from public.firm_memberships m
  where m.firm_id = v.firm_id and m.user_id = v.created_by for share;
  select * into v from public.invites i where i.id = v.id for update; -- read again, now locked
  if not found then raise exception 'invite_invalid' using errcode = 'PD404'; end if;

  if v.revoked_at is not null then raise exception 'invite_revoked' using errcode = 'PD410'; end if;
  if v.used_at is not null then raise exception 'invite_used' using errcode = 'PD410'; end if;
  if v.expires_at <= now() then raise exception 'invite_expired' using errcode = 'PD410'; end if;
  -- The grant is only as good as its creator's current authority.
  if v_creator is null or v_creator not in ('owner', 'admin') or (v.role = 'admin' and v_creator <> 'owner') then
    raise exception 'invite_revoked' using errcode = 'PD410';
  end if;

  select m.role into v_existing from public.firm_memberships m
  where m.firm_id = v.firm_id and m.user_id = p_actor for share;
  if v_existing is not null and (
    v_existing <> v.role or v.workspace_id is null or exists (
      select 1 from public.workspace_memberships wm where wm.workspace_id = v.workspace_id and wm.user_id = p_actor)
  ) then
    raise exception 'already_member' using errcode = 'PD409';
  end if;

  if v_existing is null then
    insert into public.firm_memberships (firm_id, user_id, role) values (v.firm_id, p_actor, v.role);
  end if;
  if v.workspace_id is not null then
    insert into public.workspace_memberships (firm_id, workspace_id, user_id) values (v.firm_id, v.workspace_id, p_actor);
  end if;
  update public.invites i set used_at = now(), used_by = p_actor where i.id = v.id;
  return query select v.firm_id, v.workspace_id, v.role;
exception when unique_violation then
  -- The same person was added by another request at the same moment. Nothing is used up.
  raise exception 'already_member' using errcode = 'PD409';
end $$;
