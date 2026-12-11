-- Plans and their limits, enforced by the database.
--
-- Every event is on a plan: 'free', 'event' or 'plus'. The plan sets how many contributors (contacts)
-- and committee members the event may have, which features it may use, and how many SMS it includes.
-- Limits are read from the public pricing that super admins edit (settings 'pricing' →
-- plans[].limits), and fall back to the defaults in private.default_limits() below.
--
-- Only a super admin (or the service role, e.g. the payment callback) can change an event's plan,
-- through private.apply_plan(), which also credits the SMS the new plan includes.
-- supabase/tests/plans.test.sql proves the rules.

alter table public.events
  add column plan text not null default 'free' check (plan in ('free', 'event', 'plus')),
  add column plan_changed_at timestamptz;

-- ---------------------------------------------------------------- limits

/** Built-in limits, used when the saved pricing has none. null = unlimited. Keep in step with web/src/domain/plans.ts. */
create or replace function private.default_limits(p text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p
    when 'free'  then '{"contributors": 50,   "committee": 2,    "sms": 20,  "cards": false, "smsMatching": false, "export": false}'::jsonb
    when 'event' then '{"contributors": 300,  "committee": 10,   "sms": 200, "cards": true,  "smsMatching": true,  "export": true}'::jsonb
    when 'plus'  then '{"contributors": null, "committee": null, "sms": 600, "cards": true,  "smsMatching": true,  "export": true}'::jsonb
  end;
$$;

/** The limits for a plan: the defaults, overridden by whatever super admins saved in the pricing. */
create or replace function private.plan_limits(p text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.default_limits(p) || coalesce((
    select pl -> 'limits'
    from public.settings s, jsonb_array_elements(s.value -> 'plans') pl
    where s.key = 'pricing' and pl ->> 'id' = p and jsonb_typeof(pl -> 'limits') = 'object'
    limit 1
  ), '{}'::jsonb);
$$;

create or replace function private.event_limits(eid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.plan_limits(e.plan) from public.events e where e.id = eid;
$$;

/** Raised as: plan_limit:<what>. The web app turns that into an upgrade prompt. */
create or replace function private.over_limit(eid text, what text, current_count bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_typeof(private.event_limits(eid) -> what) = 'number'
    and current_count >= (private.event_limits(eid) ->> what)::bigint, false);
$$;

create or replace function private.has_feature(eid text, feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((private.event_limits(eid) ->> feature)::boolean, false);
$$;

-- ---------------------------------------------------------------- enforcement triggers

-- Contributors: one contact row each.
create or replace function private.contacts_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialise inserts for one event so a bulk import cannot race past the limit.
  perform 1 from public.events where id = new.event_id for update;
  if private.over_limit(new.event_id, 'contributors',
       (select count(*) from public.contacts c where c.event_id = new.event_id)) then
    raise exception 'plan_limit:contributors' using errcode = 'P0001',
      hint = 'This event''s plan allows ' || (private.event_limits(new.event_id) ->> 'contributors') || ' contributors. Upgrade to add more.';
  end if;
  return new;
end $$;
create trigger contacts_limit before insert on public.contacts for each row execute function private.contacts_limit();

-- Committee: member rows other than the owner.
create or replace function private.members_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'owner' then return new; end if;
  perform 1 from public.events where id = new.event_id for update;
  if private.over_limit(new.event_id, 'committee',
       (select count(*) from public.members m where m.event_id = new.event_id and m.role <> 'owner')) then
    raise exception 'plan_limit:committee' using errcode = 'P0001',
      hint = 'This event''s plan allows ' || (private.event_limits(new.event_id) ->> 'committee') || ' committee members. Upgrade to add more.';
  end if;
  return new;
end $$;
create trigger members_limit before insert on public.members for each row execute function private.members_limit();

-- Invitation cards need a paid plan.
create or replace function private.cards_feature() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_feature(new.event_id, 'cards') then
    raise exception 'plan_limit:cards' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger cards_feature before insert on public.cards for each row execute function private.cards_feature();

-- Payments read from mobile-money SMS need a paid plan. Manual and cash payments are always allowed.
create or replace function private.payments_feature() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source in ('pasted_sms', 'companion_app') and not private.has_feature(new.event_id, 'smsMatching') then
    raise exception 'plan_limit:smsMatching' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger payments_feature before insert on public.payments for each row execute function private.payments_feature();

-- ---------------------------------------------------------------- plan changes

-- New events start on Free with Free's SMS, whatever the client sends (super admins may set more).
create or replace function private.events_new() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_super_admin() then return new; end if;
  new.plan := 'free';
  new.plan_changed_at := null;
  new.sms_credits := coalesce((private.plan_limits('free') ->> 'sms')::integer, 0);
  new.whatsapp_credits := 0;
  return new;
end $$;
create trigger events_new before insert on public.events for each row execute function private.events_new();

-- The insert policy checked for zero credits; the trigger above now sets them.
drop policy events_create on public.events;
create policy events_create on public.events for insert to authenticated
  with check (
    private.is_verified()
    and owner_id = auth.uid()
    and member_ids = array[auth.uid()]
    and status = 'active'
  );

-- The committee may not change the plan itself.
create or replace function private.events_plan_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_super_admin() then return new; end if;
  if new.plan is distinct from old.plan or new.plan_changed_at is distinct from old.plan_changed_at then
    raise exception 'Only a payment or a super admin can change an event''s plan' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger events_plan_guard before update on public.events for each row execute function private.events_plan_guard();

/**
 * Moves an event to a plan and credits the extra SMS the new plan includes (never takes credits away).
 * Used by set_event_plan() below and by the payment callback (service role). Returns the SMS added.
 */
create or replace function private.apply_plan(eid text, new_plan text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  old_plan text;
  extra integer;
begin
  if new_plan not in ('free', 'event', 'plus') then
    raise exception 'Unknown plan %', new_plan using errcode = '22023';
  end if;
  select plan into old_plan from public.events where id = eid for update;
  if not found then raise exception 'No event %', eid using errcode = 'P0002'; end if;
  extra := greatest(0,
    coalesce((private.plan_limits(new_plan) ->> 'sms')::integer, 0)
    - coalesce((private.plan_limits(old_plan) ->> 'sms')::integer, 0));
  update public.events
    set plan = new_plan, plan_changed_at = now(), sms_credits = sms_credits + extra
    where id = eid;
  return extra;
end $$;
revoke all on function private.apply_plan(text, text) from public, anon, authenticated;

/** Super admin: put an event on a plan by hand (e.g. paid in cash, or a free upgrade). */
create or replace function public.set_event_plan(event_id text, plan text) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then
    raise exception 'Only a super admin can set a plan' using errcode = '42501';
  end if;
  insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), set_event_plan.event_id, auth.uid(), 'plan.set', set_event_plan.plan);
  return private.apply_plan(set_event_plan.event_id, set_event_plan.plan);
end $$;
revoke all on function public.set_event_plan(text, text) from public, anon;
grant execute on function public.set_event_plan(text, text) to authenticated;

-- Helpers used inside policies/triggers must stay callable by the API roles (apply_plan excepted).
grant execute on function private.default_limits(text), private.plan_limits(text), private.event_limits(text),
  private.over_limit(text, text, bigint), private.has_feature(text, text) to anon, authenticated;

-- ---------------------------------------------------------------- orders (manual payments for now)
--
-- Until a payment gateway is connected, the committee pays the platform's Lipa number (shown from
-- settings 'billing') and records the transaction reference here with request_order(). A super admin
-- checks the money arrived and calls confirm_order(), which upgrades the plan or adds the SMS once.
-- The amount is always worked out here from the saved pricing, never taken from the client.

create table public.orders (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  kind text not null check (kind in ('plan', 'sms')),
  plan text check (plan in ('event', 'plus')),
  sms integer check (sms > 0),
  amount bigint not null check (amount >= 0),
  method text not null default 'other',
  payer_phone text not null default '',
  reference text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  requested_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  check ((kind = 'plan' and plan is not null) or (kind = 'sms' and sms is not null))
);
create index orders_event_idx on public.orders (event_id);
create index orders_pending_idx on public.orders (created_at) where status = 'pending';
-- One transaction reference can only pay for one order.
create unique index orders_reference_idx on public.orders (upper(reference)) where status <> 'rejected';

alter table public.orders enable row level security;
revoke all on public.orders from anon, authenticated;
grant select on public.orders to authenticated;
create policy orders_read on public.orders for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
-- No insert/update policy: orders change only through the functions below.

/** Price of a plan in TZS from the saved pricing (defaults: free 0, event 300,000, plus 600,000). */
create or replace function private.plan_price(p text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (pl ->> 'price')::bigint
    from public.settings s, jsonb_array_elements(s.value -> 'plans') pl
    where s.key = 'pricing' and pl ->> 'id' = p limit 1
  ), case p when 'event' then 300000 when 'plus' then 600000 else 0 end);
$$;

/** Price of an SMS bundle in TZS, or null when no bundle of that size is on sale. */
create or replace function private.sms_bundle_price(n integer) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select (b ->> 'price')::bigint
       from public.settings s, jsonb_array_elements(s.value -> 'smsBundles') b
      where s.key = 'pricing' and (b ->> 'sms')::integer = n limit 1),
    case when not exists (select 1 from public.settings s where s.key = 'pricing' and jsonb_typeof(s.value -> 'smsBundles') = 'array')
      then case n when 500 then 17500 when 2000 then 60000 when 10000 then 250000 end end);
$$;

create or replace function private.plan_rank(p text) returns integer
language sql immutable set search_path = '' as $$
  select case p when 'free' then 0 when 'event' then 1 when 'plus' then 2 end;
$$;

/**
 * Committee: record a payment made to the platform's Lipa number.
 * kind 'plan' with plan 'event'/'plus' (pays the difference from the current plan),
 * or kind 'sms' with the bundle size. Returns the new order.
 */
create or replace function public.request_order(
  event_id text, kind text, plan text default null, sms integer default null,
  method text default 'other', payer_phone text default '', reference text default ''
) returns setof public.orders
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events;
  amt bigint;
  ref text := upper(btrim(coalesce(reference, '')));
begin
  if not private.is_member(request_order.event_id) then
    raise exception 'Not on this event''s committee' using errcode = '42501';
  end if;
  select * into ev from public.events e where e.id = request_order.event_id;
  if length(ref) < 6 then
    raise exception 'Enter the transaction reference from the payment SMS' using errcode = '22023';
  end if;
  if request_order.kind = 'plan' then
    if request_order.plan not in ('event', 'plus') or private.plan_rank(request_order.plan) <= private.plan_rank(ev.plan) then
      raise exception 'This event is already on that plan or a higher one' using errcode = '22023';
    end if;
    amt := greatest(0, private.plan_price(request_order.plan) - private.plan_price(ev.plan));
  elsif request_order.kind = 'sms' then
    amt := private.sms_bundle_price(request_order.sms);
    if amt is null then raise exception 'No SMS bundle of that size' using errcode = '22023'; end if;
  else
    raise exception 'kind must be plan or sms' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders o where upper(o.reference) = ref and o.status <> 'rejected') then
    raise exception 'That transaction reference has already been used' using errcode = '23505';
  end if;
  return query insert into public.orders (id, event_id, kind, plan, sms, amount, method, payer_phone, reference, requested_by)
    values (replace(gen_random_uuid()::text, '-', ''), request_order.event_id, request_order.kind,
      case when request_order.kind = 'plan' then request_order.plan end,
      case when request_order.kind = 'sms' then request_order.sms end,
      amt, coalesce(request_order.method, 'other'), coalesce(btrim(request_order.payer_phone), ''), ref, auth.uid())
    returning *;
end $$;

/** Super admin: the money arrived. Upgrades the plan or adds the SMS, once. Returns the SMS added. */
create or replace function public.confirm_order(order_id text, note text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  added integer := 0;
  cur text;
begin
  if not private.is_super_admin() and auth.uid() is not null then
    raise exception 'Only a super admin can confirm a payment' using errcode = '42501';
  end if;
  select * into o from public.orders where id = order_id for update;
  if not found then raise exception 'No order %', order_id using errcode = 'P0002'; end if;
  if o.status <> 'pending' then raise exception 'This order is already %', o.status using errcode = '22023'; end if;
  if o.kind = 'plan' then
    select plan into cur from public.events where id = o.event_id;
    if private.plan_rank(o.plan) > private.plan_rank(cur) then
      added := private.apply_plan(o.event_id, o.plan);
    end if;
  else
    update public.events set sms_credits = sms_credits + o.sms where id = o.event_id;
    added := o.sms;
  end if;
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
  if not private.is_super_admin() and auth.uid() is not null then
    raise exception 'Only a super admin can reject a payment' using errcode = '42501';
  end if;
  update public.orders set status = 'rejected', decided_by = auth.uid(), decided_at = now(), note = reject_order.note
    where id = order_id and status = 'pending';
  if not found then raise exception 'No pending order %', order_id using errcode = 'P0002'; end if;
  insert into public.audit (id, event_id, actor_id, action, target)
    select replace(gen_random_uuid()::text, '-', ''), o.event_id, auth.uid(), 'order.rejected', o.id
    from public.orders o where o.id = order_id;
end $$;

revoke all on function public.request_order(text, text, text, integer, text, text, text),
  public.confirm_order(text, text), public.reject_order(text, text) from public, anon;
grant execute on function public.request_order(text, text, text, integer, text, text, text),
  public.confirm_order(text, text), public.reject_order(text, text) to authenticated;
grant execute on function private.plan_price(text), private.sms_bundle_price(integer), private.plan_rank(text)
  to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;
