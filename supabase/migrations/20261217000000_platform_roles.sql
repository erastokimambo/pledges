-- Platform users and roles (Super admin → Users & roles).
--
-- Until now the two owner emails were the only super admins, written into private.is_super_admin().
-- They stay as "owners": always super admin, and nobody can take that away (no lock-out).
-- Everyone else gets platform roles from public.platform_roles:
--   super_admin  everything an owner can do
--   support      sees every event and its data, read only, to help customers
--   finance      confirms or rejects customer payments (orders); sees events and orders
-- Roles are changed only by the "admin" Edge Function, by a super admin with a fresh authenticator code.
-- New read policies should use private.can_read_all() where they used private.is_super_admin().

create table public.platform_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  roles text[] not null default '{}' check (roles <@ array['super_admin', 'support', 'finance']::text[]),
  note text,
  added_by uuid,
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

/** The owner accounts: always super admin. */
create or replace function private.is_owner(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = uid
      and u.email_confirmed_at is not null
      and lower(u.email) in ('kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com')
  );
$$;

/** True when the signed-in, verified user holds platform role r. */
create or replace function private.has_platform_role(r text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_roles p join auth.users u on u.id = p.user_id
    where p.user_id = auth.uid() and r = any (p.roles)
      and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
  );
$$;

create or replace function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner() or private.has_platform_role('super_admin');
$$;

/** Super admins and support staff read every event's data. */
create or replace function private.can_read_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or private.has_platform_role('support');
$$;

/** Super admins and finance staff decide customer payments. */
create or replace function private.is_finance() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or private.has_platform_role('finance');
$$;

-- Every read policy that let super admins in now lets support in too.
do $$
declare p record;
begin
  for p in
    select tablename, policyname, qual from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual like '%private.is_super_admin()%'
  loop
    execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename,
      replace(p.qual, 'private.is_super_admin()', 'private.can_read_all()'));
  end loop;
end $$;

-- Finance also sees events (for names) and orders.
alter policy events_read on public.events
  using (private.can_read_all() or private.is_finance() or auth.uid() = any (member_ids));
alter policy orders_read on public.orders
  using (private.can_read_all() or private.is_finance() or private.is_member(event_id));

alter table public.platform_roles enable row level security;
revoke all on public.platform_roles from anon, authenticated;
grant select on public.platform_roles to authenticated;
grant all on public.platform_roles to service_role;
create policy platform_roles_read on public.platform_roles for select to authenticated
  using (user_id = auth.uid() or private.can_read_all());

-- Orders: finance may decide them too (was super admin only).
create or replace function public.confirm_order(order_id text, note text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  added integer := 0;
  cur text;
  claims text;
  sub text;
begin
  if not private.is_finance() and auth.uid() is not null then
    raise exception 'Only a super admin or finance can confirm a payment' using errcode = '42501';
  end if;
  select * into o from public.orders where id = order_id for update;
  if not found then raise exception 'No order %', order_id using errcode = 'P0002'; end if;
  if o.status <> 'pending' then raise exception 'This order is already %', o.status using errcode = '22023'; end if;
  -- Adding credits is a system change (events_guard allows only super admins): finance staff are not super admins,
  -- so the credit step runs without the caller's identity, then the identity comes back for the audit row.
  claims := current_setting('request.jwt.claims', true);
  sub := current_setting('request.jwt.claim.sub', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if o.kind = 'plan' then
    select plan into cur from public.events where id = o.event_id;
    if private.plan_rank(o.plan) > private.plan_rank(cur) then
      added := private.apply_plan(o.event_id, o.plan);
    end if;
  else
    update public.events set sms_credits = sms_credits + o.sms where id = o.event_id;
    added := o.sms;
  end if;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  update public.orders set status = 'paid', decided_by = auth.uid(), decided_at = now(), note = confirm_order.note
    where id = o.id;
  insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), o.event_id, auth.uid(), 'order.paid', o.id);
  return added;
end $$;

/** Super admin: the money did not arrive (or the reference is wrong). */
create or replace function public.reject_order(order_id text, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_finance() and auth.uid() is not null then
    raise exception 'Only a super admin or finance can reject a payment' using errcode = '42501';
  end if;
  update public.orders set status = 'rejected', decided_by = auth.uid(), decided_at = now(), note = reject_order.note
    where id = order_id and status = 'pending';
  if not found then raise exception 'No pending order %', order_id using errcode = 'P0002'; end if;
  insert into public.audit (id, event_id, actor_id, action, target)
    select replace(gen_random_uuid()::text, '-', ''), o.event_id, auth.uid(), 'order.rejected', o.id
    from public.orders o where o.id = order_id;
end $$;

-- Authenticator setup from the SQL editor works for every super admin, not just the owners.
create or replace function private.setup_2fa(admin_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  raw bytea := extensions.gen_random_bytes(20);
  alphabet text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  bits text := '';
  secret text := '';
  i int;
begin
  select id into uid from auth.users where lower(email) = lower(admin_email) and email_confirmed_at is not null;
  if uid is null then raise exception 'No confirmed account with email %', admin_email; end if;
  if not (private.is_owner(uid) or exists (select 1 from public.platform_roles p where p.user_id = uid and 'super_admin' = any (p.roles))) then
    raise exception '% is not a super admin (see private.is_super_admin)', admin_email;
  end if;
  for i in 0 .. length(raw) - 1 loop
    bits := bits || lpad((get_byte(raw, i)::bit(8))::text, 8, '0');
  end loop;
  i := 1;
  while i <= length(bits) loop
    secret := secret || substr(alphabet, ('b' || rpad(substr(bits, i, 5), 5, '0'))::bit(5)::int + 1, 1);
    i := i + 5;
  end loop;
  insert into public.admin_secrets (user_id, totp_secret) values (uid, secret)
    on conflict (user_id) do update set totp_secret = excluded.totp_secret, created_at = now();
  return format('otpauth://totp/Pledges:%s?secret=%s&issuer=Pledges', lower(admin_email), secret);
end $$;
revoke all on function private.setup_2fa(text) from public, anon, authenticated;

/** The signed-in user's platform roles; owners get 'owner' and 'super_admin'. The app uses it to show the admin area. */
create or replace function public.my_platform_roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when private.is_owner() then array['owner', 'super_admin']
    when (select coalesce(u.email_confirmed_at, u.phone_confirmed_at) from auth.users u where u.id = auth.uid()) is null then '{}'::text[]
    else coalesce((select p.roles from public.platform_roles p where p.user_id = auth.uid()), '{}')
  end;
$$;
revoke all on function public.my_platform_roles() from public, anon;
grant execute on function public.my_platform_roles() to authenticated;

/** Everyone with an account, for Super admin → Users & roles. Super admins and support only. */
create or replace function public.admin_users()
returns table (
  id uuid, email text, phone text, name text, verified boolean,
  created_at timestamptz, last_sign_in_at timestamptz,
  owner boolean, roles text[], note text, events integer, has_2fa boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_read_all() then
    raise exception 'Only super admins and support can list users' using errcode = '42501';
  end if;
  return query
    select u.id, lower(u.email)::text, case when u.phone is null or u.phone = '' then null else '+' || ltrim(u.phone, '+') end,
      nullif(trim(coalesce(nullif(u.raw_user_meta_data ->> 'name', ''),
        concat_ws(' ', u.raw_user_meta_data ->> 'first_name', u.raw_user_meta_data ->> 'last_name'), '')), ''),
      (u.email_confirmed_at is not null or u.phone_confirmed_at is not null),
      u.created_at, u.last_sign_in_at,
      private.is_owner(u.id),
      case when private.is_owner(u.id) then array['super_admin'] else coalesce(p.roles, '{}') end,
      p.note,
      (select count(*)::int from public.events e where u.id = any (e.member_ids)),
      exists (select 1 from public.admin_secrets s where s.user_id = u.id)
    from auth.users u left join public.platform_roles p on p.user_id = u.id
    order by u.created_at desc;
end $$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
