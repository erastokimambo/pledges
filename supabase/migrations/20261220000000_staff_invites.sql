-- Super admin → Users → "+ Invite user": invite staff by phone before they have an account.
--
-- The admin Edge Function calls public.invite_staff() (service role only):
--   * a confirmed account already has that phone  -> the roles are given now ('granted')
--   * no account yet                              -> an open invite is kept ('invited')
-- When someone confirms that phone (phone sign-up, or adding the phone later), the trigger on auth.users
-- gives them the invited roles and marks the invite accepted. Phones match on their last 9 digits.

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  phone text not null,                 -- +255712345678
  name text,
  roles text[] not null check (cardinality(roles) > 0 and roles <@ array['super_admin', 'support', 'finance']::text[]),
  invited_by uuid,
  created_at timestamptz not null default now(),
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz
);
create unique index staff_invites_open_phone on public.staff_invites (right(regexp_replace(phone, '\D', '', 'g'), 9))
  where accepted_at is null;

alter table public.staff_invites enable row level security;
revoke all on public.staff_invites from anon, authenticated;
grant select on public.staff_invites to authenticated;
grant all on public.staff_invites to service_role;
create policy staff_invites_read on public.staff_invites for select to authenticated using (private.can_read_all());

/** Adds roles to a user's platform roles (keeps the ones they have). */
create or replace function private.add_platform_roles(uid uuid, add_roles text[], by uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.platform_roles (user_id, roles, added_by)
  values (uid, add_roles, by)
  on conflict (user_id) do update
    set roles = (select array(select distinct r from unnest(public.platform_roles.roles || excluded.roles) r order by r)),
        updated_at = now();
$$;

/** Invite (or directly give roles to) the person with this phone. Service role only (admin Edge Function). */
create or replace function public.invite_staff(p_phone text, p_name text, p_roles text[], p_by uuid)
returns table (status text, user_id uuid, invite_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  last9 text := right(regexp_replace(p_phone, '\D', '', 'g'), 9);
  uid uuid;
  iid uuid;
begin
  if length(last9) < 9 then raise exception 'Not a phone number' using errcode = '22023'; end if;
  select u.id into uid from auth.users u
    where u.phone_confirmed_at is not null and right(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'), 9) = last9
    order by u.created_at limit 1;
  if uid is not null then
    perform private.add_platform_roles(uid, p_roles, p_by);
    return query select 'granted'::text, uid, null::uuid;
    return;
  end if;
  delete from public.staff_invites i where i.accepted_at is null and right(regexp_replace(i.phone, '\D', '', 'g'), 9) = last9;
  insert into public.staff_invites (phone, name, roles, invited_by) values (p_phone, nullif(trim(p_name), ''), p_roles, p_by)
    returning id into iid;
  return query select 'invited'::text, null::uuid, iid;
end $$;
revoke all on function public.invite_staff(text, text, text[], uuid) from public, anon, authenticated;
grant execute on function public.invite_staff(text, text, text[], uuid) to service_role;

/** On a confirmed phone, hand over any open staff invite for it. */
create or replace function public.claim_staff_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  inv public.staff_invites;
begin
  if new.phone_confirmed_at is null or coalesce(new.phone, '') = '' then return new; end if;
  select * into inv from public.staff_invites i
    where i.accepted_at is null
      and right(regexp_replace(i.phone, '\D', '', 'g'), 9) = right(regexp_replace(new.phone, '\D', '', 'g'), 9)
    limit 1;
  if not found then return new; end if;
  perform private.add_platform_roles(new.id, inv.roles, inv.invited_by);
  update public.staff_invites set accepted_by = new.id, accepted_at = now() where id = inv.id;
  insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), '_platform', null, 'staff_invite.accepted', inv.phone || ': ' || array_to_string(inv.roles, ', '));
  return new;
exception when others then
  -- Never block a sign-up because of an invite.
  raise warning 'claim_staff_invite: %', sqlerrm;
  return new;
end $$;
revoke all on function public.claim_staff_invite() from public, anon, authenticated;

create trigger claim_staff_invite
  after insert or update of phone_confirmed_at, phone on auth.users
  for each row execute function public.claim_staff_invite();
