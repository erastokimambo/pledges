-- Card design for a fee.
--
-- On the Cards page a committee can ask our designer to make the event's invitation card. They pay
-- the card design fee to the platform's Lipa number, as for an upgrade, and record it with
-- request_order(kind => 'design', brief => '...'). The brief says what they want (colours, wording,
-- photos to send on WhatsApp). Finance or a super admin confirms the money arrived; the design team
-- then makes the card. Confirming a design order changes nothing on the event.
--
-- The fee comes from settings 'pricing' -> cardDesign (TZS), 50,000 until one is saved.

-- Orders can now be for a card design, with the committee's brief.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%'
  loop
    execute format('alter table public.orders drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.orders
  add column if not exists brief text check (brief is null or length(brief) <= 2000),
  add constraint orders_kind_check check (kind in ('plan', 'sms', 'design')),
  add constraint orders_kind_fields_check check (
    (kind = 'plan' and plan is not null) or (kind = 'sms' and sms is not null) or (kind = 'design'));

/** Card design fee in TZS from the saved pricing (default 50,000). */
create or replace function private.card_design_price() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (s.value ->> 'cardDesign')::bigint from public.settings s
    where s.key = 'pricing' and jsonb_typeof(s.value -> 'cardDesign') = 'number'
  ), 50000);
$$;
grant execute on function private.card_design_price() to anon, authenticated;

-- request_order gains a brief (for a card design). Dropped and made again so calls with the old
-- seven arguments still find exactly one function.
drop function if exists public.request_order(text, text, text, integer, text, text, text);

/**
 * Committee: record a payment made to the platform's Lipa number.
 * kind 'plan' with plan 'event'/'plus' (pays the difference from the current plan),
 * kind 'sms' with the bundle size, or kind 'design' with a brief. Returns the new order.
 */
create or replace function public.request_order(
  event_id text, kind text, plan text default null, sms integer default null,
  method text default 'other', payer_phone text default '', reference text default '', brief text default null
) returns setof public.orders
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events;
  amt bigint;
  ref text := upper(btrim(coalesce(reference, '')));
  b text := nullif(btrim(coalesce(request_order.brief, '')), '');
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
  elsif request_order.kind = 'design' then
    if b is null then
      raise exception 'Tell us what the card should look like' using errcode = '22023';
    end if;
    amt := private.card_design_price();
  else
    raise exception 'kind must be plan, sms or design' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders o where upper(o.reference) = ref and o.status <> 'rejected') then
    raise exception 'That transaction reference has already been used' using errcode = '23505';
  end if;
  return query insert into public.orders (id, event_id, kind, plan, sms, amount, method, payer_phone, reference, requested_by, brief)
    values (replace(gen_random_uuid()::text, '-', ''), request_order.event_id, request_order.kind,
      case when request_order.kind = 'plan' then request_order.plan end,
      case when request_order.kind = 'sms' then request_order.sms end,
      amt, coalesce(request_order.method, 'other'), coalesce(btrim(request_order.payer_phone), ''), ref, auth.uid(),
      case when request_order.kind = 'design' then left(b, 2000) end)
    returning *;
end $$;
revoke all on function public.request_order(text, text, text, integer, text, text, text, text) from public, anon;
grant execute on function public.request_order(text, text, text, integer, text, text, text, text) to authenticated;

-- Confirming: a plan upgrades, a bundle adds SMS, a card design only marks the order paid.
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
  elsif o.kind = 'sms' then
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
