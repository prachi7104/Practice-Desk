-- Fixes from the Phase 1 review. "create or replace" keeps the existing grants.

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
end $$;

create or replace function public.redeem_invite(p_actor uuid, p_token_hash_hex text)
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
exception when unique_violation then
  -- The same person was added by another request at the same moment. Nothing is used up.
  raise exception 'already_member' using errcode = 'PD409';
end $$;
