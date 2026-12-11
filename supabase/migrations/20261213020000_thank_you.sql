-- Automatic thank-yous after the event.
--
-- Each event can have one thank-you plan: when to send (a day and an hour, Tanzania time), on which
-- channel, the text, and who gets it (everyone who paid, and optionally guests who checked in).
-- An hourly pg_cron job queues the messages through private.enqueue_messages (credits are spent there,
-- all or nothing), and the shared send-messages job sends them. Each contact is thanked at most once per
-- event (dedupe_key 'thank_you:<contact_id>'), so re-running or pressing "Send now" never sends twice.
-- If the event is short of credits the plan waits as 'no_credits' and goes out on the next run after a top-up.
-- For 30 days after the send time the job keeps running hourly, so someone who pays late is thanked too.

create table public.thank_you_plans (
  id text primary key,                         -- = event_id: one plan per event
  event_id text not null references public.events (id) on delete cascade,
  enabled boolean not null default true,
  channel text not null default 'sms' check (channel in ('sms', 'whatsapp')),
  send_on date,                                -- null = the day after the event date
  send_hour integer not null default 10 check (send_hour between 0 and 23), -- Tanzania time (EAT)
  include_paid boolean not null default true,  -- contributors with a matched payment
  include_guests boolean not null default false, -- guests who checked in at the venue
  body text not null,
  status text not null default 'waiting' check (status in ('waiting', 'no_credits', 'done')),
  queued integer not null default 0,           -- thank-yous queued for this event so far
  last_run_at timestamptz,
  last_note text,
  created_at timestamptz not null default now(),
  check (id = event_id),
  check (include_paid or include_guests)
);

create trigger keep_event_id before update on public.thank_you_plans for each row execute function private.keep_event_id();

alter table public.thank_you_plans enable row level security;
revoke all on public.thank_you_plans from anon, authenticated;
grant select, insert, update, delete on public.thank_you_plans to authenticated;

create policy thank_you_plans_read on public.thank_you_plans for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
create policy thank_you_plans_create on public.thank_you_plans for insert to authenticated
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy thank_you_plans_update on public.thank_you_plans for update to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy thank_you_plans_delete on public.thank_you_plans for delete to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));

-- ---------------------------------------------------------------- filling the text

/** 'TZS 1,250,000', like tzs() in web/src/domain/money.ts. */
create or replace function private.tzs(n bigint) returns text
language sql immutable set search_path = '' as $$
  select 'TZS ' || trim(to_char(coalesce(n, 0), 'FM999,999,999,999,990'));
$$;

/** '17 Apr 2027' from an ISO date, like date() in web/src/components/ui.tsx; '' when not a date. */
create or replace function private.display_date(d text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  return to_char(left(d, 10)::date, 'FMDD Mon YYYY');
exception when others then
  return '';
end $$;

/** Fills {name} {event} {date} {pledged} {paid} {balance} {link} like fillTemplate() in web/src/domain/messages.ts. */
create or replace function private.fill_template(body text, channel text, name text, event_name text, event_date text,
                                                 pledged bigint, paid bigint, link text)
returns text
language sql immutable set search_path = '' as $$
  select replace(replace(replace(replace(replace(replace(replace(body,
    '{name}', split_part(trim(coalesce(name, '')), ' ', 1)),
    '{event}', coalesce(event_name, '')),
    '{date}', private.display_date(event_date)),
    '{pledged}', private.tzs(pledged)),
    '{paid}', private.tzs(paid)),
    '{balance}', private.tzs(greatest(0, coalesce(pledged, 0) - coalesce(paid, 0)))),
    '{link}', coalesce(link, ''))
  || case when channel = 'sms' then ' STOP kujiondoa' else '' end;
$$;

-- ---------------------------------------------------------------- who gets one

/**
 * The people a plan thanks, with their filled message. Contacts who opted out or have no phone are left out.
 * Paid = payments that are matched or in review, linked to the contact directly or through a pledge
 * (the same rule as the web app's totals).
 */
create or replace function private.thank_you_items(p public.thank_you_plans) returns jsonb
language sql stable security definer set search_path = '' as $$
  with ev as (select * from public.events where id = p.event_id),
  pledged as (
    select contact_id, sum(amount)::bigint as amount from public.pledges where event_id = p.event_id group by contact_id
  ),
  paid as (
    select coalesce(pay.contact_id, pl.contact_id) as contact_id, sum(pay.amount)::bigint as amount
    from public.payments pay left join public.pledges pl on pl.id = pay.pledge_id
    where pay.event_id = p.event_id and pay.status <> 'unmatched' and coalesce(pay.contact_id, pl.contact_id) is not null
    group by 1
  ),
  came as (
    select contact_id from public.cards where event_id = p.event_id and checked_in > 0 group by contact_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'contact_id', c.id,
      'dedupe_key', 'thank_you:' || c.id,
      'body', private.fill_template(p.body, p.channel, c.name, ev.name, ev.date,
                                    coalesce(pl.amount, 0), coalesce(pd.amount, 0), null)
    ) order by c.name, c.id), '[]'::jsonb)
  from public.contacts c
  cross join ev
  left join pledged pl on pl.contact_id = c.id
  left join paid pd on pd.contact_id = c.id
  where c.event_id = p.event_id
    and coalesce(c.opted_out, false) = false
    and coalesce(c.phone, '') <> ''
    and ((p.include_paid and coalesce(pd.amount, 0) > 0)
         or (p.include_guests and exists (select 1 from came where came.contact_id = c.id)));
$$;

-- ---------------------------------------------------------------- running a plan

/**
 * Queues one plan's thank-yous now and records the outcome on the plan. Returns the messages queued.
 * Short of credits: nothing is queued, the plan waits as 'no_credits' and the next run tries again.
 */
create or replace function private.run_thank_you_plan(p_event_id text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  p public.thank_you_plans;
  items jsonb;
  fresh integer;
begin
  select * into p from public.thank_you_plans where event_id = p_event_id for update;
  if not found then return 0; end if;
  items := private.thank_you_items(p);
  -- Count only people not thanked yet (enqueue_messages skips the rest and charges nothing for them).
  select count(*) into fresh from jsonb_array_elements(items) i
    where not exists (select 1 from public.messages m where m.event_id = p_event_id and m.dedupe_key = i ->> 'dedupe_key');
  if fresh = 0 then
    update public.thank_you_plans set status = 'done', last_run_at = now(),
      last_note = case when p.status = 'done' then p.last_note else 'Nobody to thank yet' end
      where id = p.id;
    return 0;
  end if;
  begin
    perform private.enqueue_messages(p_event_id, p.channel, 'thank_you', items);
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'insufficient_credits' then raise; end if;
    update public.thank_you_plans set status = 'no_credits', last_run_at = now(),
      last_note = format('%s thank-yous waiting: not enough %s credits', fresh, case when p.channel = 'sms' then 'SMS' else 'WhatsApp' end)
      where id = p.id;
    return 0;
  end;
  update public.thank_you_plans set status = 'done', last_run_at = now(),
    queued = (select count(*) from public.messages m where m.event_id = p_event_id and m.dedupe_key like 'thank\_you:%'),
    last_note = format('%s thank-yous queued', fresh)
    where id = p.id;
  insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), p_event_id, auth.uid(), 'thank_yous', format('%s %s', fresh, p.channel));
  return fresh;
end $$;

/**
 * Hourly job: runs every enabled plan on an open event whose send time (Tanzania time) has come, for 30 days
 * after it, so late contributors are thanked too. Returns the number of plans run.
 */
create or replace function private.run_due_thank_yous(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select t.event_id
    from public.thank_you_plans t join public.events e on e.id = t.event_id
    cross join lateral (
      select coalesce(t.send_on, (nullif(left(e.date, 10), '')::date + 1)) + make_interval(hours => t.send_hour) as due
    ) d
    where t.enabled and e.status = 'active'
      and d.due <= (p_now at time zone 'Africa/Dar_es_Salaam')
      and d.due > (p_now at time zone 'Africa/Dar_es_Salaam') - interval '30 days'
  loop
    begin
      perform private.run_thank_you_plan(r.event_id);
      n := n + 1;
    exception when others then
      -- One broken plan must not stop the others.
      update public.thank_you_plans set last_run_at = p_now, last_note = left('Could not queue: ' || sqlerrm, 300) where event_id = r.event_id;
    end;
  end loop;
  return n;
end $$;

/** "Send now" from the web: the committee of an open event queues its thank-yous straight away. */
create or replace function public.send_thank_yous_now(p_event_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
  p public.thank_you_plans;
begin
  if not (private.is_super_admin() or (private.is_member(p_event_id) and private.event_open(p_event_id))) then
    raise exception 'Only the committee of an open event can send thank-yous' using errcode = '42501';
  end if;
  n := private.run_thank_you_plan(p_event_id);
  select * into p from public.thank_you_plans where event_id = p_event_id;
  return jsonb_build_object('queued', n, 'status', p.status, 'note', p.last_note);
end $$;

revoke all on function private.tzs(bigint), private.display_date(text),
  private.fill_template(text, text, text, text, text, bigint, bigint, text),
  private.thank_you_items(public.thank_you_plans), private.run_thank_you_plan(text),
  private.run_due_thank_yous(timestamptz), public.send_thank_yous_now(text) from public, anon, authenticated;
grant execute on function public.send_thank_yous_now(text) to authenticated;
grant execute on function private.run_due_thank_yous(timestamptz), private.run_thank_you_plan(text) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.thank_you_plans;
  end if;
end $$;

-- Hourly, five minutes past (Supabase runs pg_cron in UTC; the plan's hour is compared in Tanzania time).
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron not available: thank-you schedule not created';
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.unschedule('thank-yous') where exists (select 1 from cron.job where jobname = 'thank-yous');
  perform cron.schedule('thank-yous', '5 * * * *', 'select private.run_due_thank_yous()');
end $outer$;
