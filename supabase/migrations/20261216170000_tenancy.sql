-- Tenancy foundation: firms, client workspaces, memberships and invites.
--
-- Access model
--   * Signed-in users may only SELECT, and only rows RLS lets them see.
--   * Every mutation is a function in this file, executable by service_role only. The app server
--     calls it with p_actor taken from a verified session; the function re-checks that actor's
--     role in the same transaction as the write.
--   * Errors use SQLSTATE PD4xx, which the server maps to the matching HTTP status.

-- Nothing created later becomes reachable by accident.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;

-- Helpers live in a schema the Data API does not expose.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.member_role as enum ('owner', 'admin', 'accountant', 'client');

-- Tables ---------------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.firms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 2 and 120),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.firm_memberships (
  firm_id uuid not null references public.firms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (firm_id, user_id)
);
create index firm_memberships_user_idx on public.firm_memberships (user_id);
create unique index firm_memberships_one_owner on public.firm_memberships (firm_id) where role = 'owner';

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 2 and 120),
  index_version bigint not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (firm_id, id) -- target of composite foreign keys
);
create unique index workspaces_name_per_firm on public.workspaces (firm_id, lower(name));

-- Both foreign keys share firm_id, so a user from one firm can never be attached to another
-- firm's workspace, even by a direct insert. Leaving the firm removes its assignments.
create table public.workspace_memberships (
  firm_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (firm_id, workspace_id) references public.workspaces (firm_id, id) on delete cascade,
  foreign key (firm_id, user_id) references public.firm_memberships (firm_id, user_id) on delete cascade
);
create index workspace_memberships_user_idx on public.workspace_memberships (firm_id, user_id);
create index workspace_memberships_firm_workspace_idx on public.workspace_memberships (firm_id, workspace_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  workspace_id uuid,
  role public.member_role not null check (role <> 'owner'),
  token_hash bytea not null unique check (octet_length(token_hash) = 32), -- SHA-256, never the token
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  used_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  foreign key (firm_id, workspace_id) references public.workspaces (firm_id, id) on delete cascade,
  check (role <> 'client' or workspace_id is not null),
  check (role <> 'admin' or workspace_id is null)
);
create index invites_firm_idx on public.invites (firm_id, created_at desc);
create index invites_firm_workspace_idx on public.invites (firm_id, workspace_id);

-- Profiles follow auth.users --------------------------------------------------------------------

create function private.sync_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    -- User-supplied and only ever displayed; it grants nothing.
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Member'), 80)
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.sync_profile();
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function private.sync_profile();

-- RLS helpers -----------------------------------------------------------------------------------
-- SECURITY DEFINER lets a policy read membership tables without re-entering their own policies.
-- They only ever answer for auth.uid(), so a caller learns nothing about anyone else.

create function private.my_firm_role(p_firm uuid) returns public.member_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.firm_memberships m
  where m.firm_id = p_firm and m.user_id = (select auth.uid())
$$;

create function private.i_manage_firm(p_firm uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.firm_memberships m
    where m.firm_id = p_firm and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'))
$$;

create function private.i_can_access_workspace(p_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspaces w
    join public.firm_memberships m on m.firm_id = w.firm_id and m.user_id = (select auth.uid())
    where w.id = p_workspace
      and (m.role in ('owner', 'admin') or exists (
        select 1 from public.workspace_memberships wm
        where wm.workspace_id = w.id and wm.user_id = m.user_id)))
$$;

create function private.i_manage_user(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.firm_memberships me
    join public.firm_memberships them on them.firm_id = me.firm_id
    where me.user_id = (select auth.uid()) and me.role in ('owner', 'admin') and them.user_id = p_user)
$$;

revoke all on all functions in schema private from public, anon, authenticated, service_role;
grant execute on function
  private.my_firm_role(uuid), private.i_manage_firm(uuid),
  private.i_can_access_workspace(uuid), private.i_manage_user(uuid)
to authenticated;

-- RLS: reads only. No write policy exists for any role ------------------------------------------

alter table public.profiles enable row level security;
alter table public.firms enable row level security;
alter table public.firm_memberships enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_memberships enable row level security;
alter table public.invites enable row level security;

create policy read_self_or_managed on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.i_manage_user(id));
create policy read_member on public.firms for select to authenticated
  using (private.my_firm_role(id) is not null);
create policy read_self_or_managed on public.firm_memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.i_manage_firm(firm_id));
create policy read_accessible on public.workspaces for select to authenticated
  using (private.i_can_access_workspace(id));
create policy read_self_or_managed on public.workspace_memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.i_manage_firm(firm_id));
-- invites: deliberately no policy and no grant.

revoke all on all tables in schema public from public, anon, authenticated, service_role;
revoke all on all sequences in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated, service_role;
grant select on public.profiles, public.firms, public.firm_memberships, public.workspaces, public.workspace_memberships
  to authenticated;

-- Mutations: service_role only ------------------------------------------------------------------

-- Locks the actor's membership so a concurrent demotion cannot slip between check and write.
create function private.require_manager(p_actor uuid, p_firm uuid) returns public.member_role
language plpgsql security definer set search_path = '' as $$
declare v_role public.member_role;
begin
  select role into v_role from public.firm_memberships
  where firm_id = p_firm and user_id = p_actor for share;
  if v_role is null then raise exception 'not_found' using errcode = 'PD404'; end if;
  if v_role not in ('owner', 'admin') then raise exception 'forbidden' using errcode = 'PD403'; end if;
  return v_role;
end $$;

create function public.create_firm(p_actor uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_firm uuid;
begin
  insert into public.firms (name, created_by) values (btrim(p_name), p_actor) returning id into v_firm;
  insert into public.firm_memberships (firm_id, user_id, role) values (v_firm, p_actor, 'owner');
  return v_firm;
end $$;

create function public.create_workspace(p_actor uuid, p_firm uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_workspace uuid;
begin
  perform private.require_manager(p_actor, p_firm);
  insert into public.workspaces (firm_id, name, created_by) values (p_firm, btrim(p_name), p_actor)
  returning id into v_workspace;
  return v_workspace;
end $$;

create function public.assign_workspace_member(p_actor uuid, p_workspace uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_firm uuid; v_role public.member_role;
begin
  select firm_id into v_firm from public.workspaces where id = p_workspace;
  if v_firm is null then raise exception 'not_found' using errcode = 'PD404'; end if;
  perform private.require_manager(p_actor, v_firm);
  select role into v_role from public.firm_memberships where firm_id = v_firm and user_id = p_user for share;
  if v_role is null then raise exception 'member_not_found' using errcode = 'PD404'; end if;
  if v_role in ('owner', 'admin') then raise exception 'already_has_access' using errcode = 'PD409'; end if;
  insert into public.workspace_memberships (firm_id, workspace_id, user_id)
  values (v_firm, p_workspace, p_user) on conflict do nothing;
end $$;

create function public.unassign_workspace_member(p_actor uuid, p_workspace uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_firm uuid;
begin
  select firm_id into v_firm from public.workspaces where id = p_workspace;
  if v_firm is null then raise exception 'not_found' using errcode = 'PD404'; end if;
  perform private.require_manager(p_actor, v_firm);
  delete from public.workspace_memberships where workspace_id = p_workspace and user_id = p_user;
  if not found then raise exception 'member_not_found' using errcode = 'PD404'; end if;
end $$;

-- Ownership policy: the creator is the only owner. Ownership cannot be granted, transferred or
-- removed here, and only the owner may change roles or grant admin.
create function public.set_member_role(p_actor uuid, p_firm uuid, p_user uuid, p_role public.member_role) returns void
language plpgsql security definer set search_path = '' as $$
declare v_target public.member_role;
begin
  if private.require_manager(p_actor, p_firm) <> 'owner' or p_role = 'owner' then
    raise exception 'forbidden' using errcode = 'PD403';
  end if;
  select role into v_target from public.firm_memberships where firm_id = p_firm and user_id = p_user for update;
  if v_target is null then raise exception 'member_not_found' using errcode = 'PD404'; end if;
  if v_target = 'owner' then raise exception 'forbidden' using errcode = 'PD403'; end if;
  update public.firm_memberships set role = p_role where firm_id = p_firm and user_id = p_user;
end $$;

-- p_token_hash_hex is SHA-256 of the token. The token itself never reaches the database.
create function public.create_invite(p_actor uuid, p_firm uuid, p_role public.member_role, p_workspace uuid, p_token_hash_hex text)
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
  return query
    insert into public.invites as i (firm_id, workspace_id, role, token_hash, created_by)
    values (p_firm, p_workspace, p_role, decode(p_token_hash_hex, 'hex'), p_actor)
    returning i.id, i.expires_at;
end $$;

create function public.list_invites(p_actor uuid, p_firm uuid)
returns table (id uuid, role public.member_role, workspace_id uuid, created_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_manager(p_actor, p_firm);
  return query
    select i.id, i.role, i.workspace_id, i.created_at, i.expires_at from public.invites i
    where i.firm_id = p_firm and i.used_at is null and i.revoked_at is null and i.expires_at > now()
    order by i.created_at desc;
end $$;

create function public.revoke_invite(p_actor uuid, p_firm uuid, p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_manager(p_actor, p_firm);
  update public.invites set revoked_at = now()
  where id = p_invite and firm_id = p_firm and used_at is null and revoked_at is null;
  if not found then raise exception 'not_found' using errcode = 'PD404'; end if;
end $$;

-- Single use: the row lock makes concurrent redemptions queue, and the loser sees used_at set.
-- A failed redemption rolls back, so it never burns the invite. An existing role is never changed.
create function public.redeem_invite(p_actor uuid, p_token_hash_hex text)
returns table (firm_id uuid, workspace_id uuid, role public.member_role)
language plpgsql security definer set search_path = '' as $$
declare v public.invites; v_creator public.member_role; v_existing public.member_role;
begin
  select * into v from public.invites i where i.token_hash = decode(p_token_hash_hex, 'hex') for update;
  if not found then raise exception 'invite_invalid' using errcode = 'PD404'; end if;
  if v.revoked_at is not null then raise exception 'invite_revoked' using errcode = 'PD410'; end if;
  if v.used_at is not null then raise exception 'invite_used' using errcode = 'PD410'; end if;
  if v.expires_at <= now() then raise exception 'invite_expired' using errcode = 'PD410'; end if;

  -- The grant is only as good as its creator's current authority.
  select m.role into v_creator from public.firm_memberships m
  where m.firm_id = v.firm_id and m.user_id = v.created_by for share;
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
end $$;

grant execute on function
  public.create_firm(uuid, text),
  public.create_workspace(uuid, uuid, text),
  public.assign_workspace_member(uuid, uuid, uuid),
  public.unassign_workspace_member(uuid, uuid, uuid),
  public.set_member_role(uuid, uuid, uuid, public.member_role),
  public.create_invite(uuid, uuid, public.member_role, uuid, text),
  public.list_invites(uuid, uuid),
  public.revoke_invite(uuid, uuid, uuid),
  public.redeem_invite(uuid, text)
to service_role;
