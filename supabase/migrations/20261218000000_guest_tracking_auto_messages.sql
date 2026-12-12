-- Guest tracking and automatic messages.
--
-- 1. Cards remember when the guest first opened the card link (and how many times), when they answered,
--    and when the first person on the card arrived. A guest may now answer "maybe" as well as yes/no.
--    The committee marks a card as sent by WhatsApp from their own phone (whatsapp_shared_at); SMS cards
--    are tracked through the messages table (kind 'card').
-- 2. A message can go to a phone that is not a contact (to_phone), used for the daily summary.
-- 3. Each event can turn on automatic messages (one row per event, id = event_id):
--      - pledge reminders on a schedule (weekly or every 3 days) to everyone with a balance, until the event;
--      - an acknowledgement when a payment is matched to a contributor;
--      - a daily summary (money in today, totals, invitations) to one phone the committee chooses.
--    An hourly pg_cron job runs the reminders and the summary; acknowledgements go from a trigger on payments.
--    Everything is queued through private.enqueue_messages, so credits are spent all or nothing and every
--    message has a dedupe key (a re-run never sends twice). Short of credits, nothing is sent and the
--    row's last_note says why. Recording a payment never fails because an acknowledgement could not be queued.

-- ---------------------------------------------------------------- cards

alter table public.cards
  add column opened_at timestamptz,
  add column open_count integer not null default 0,
  add column rsvp_at timestamptz,
  add column arrived_at timestamptz,
  add column whatsapp_shared_at timestamptz;

alter table public.cards drop constraint if exists cards_rsvp_check;
alter table public.cards add constraint cards_rsvp_check check (rsvp in ('yes', 'no', 'maybe', 'pending'));

/** The first arrival on a card sets arrived_at; taking every scan back clears it. */
create or replace function private.card_arrival() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(new.checked_in, 0) > 0 and coalesce(old.checked_in, 0) = 0 then
    new.arrived_at := coalesce(new.arrived_at, now());
  elsif coalesce(new.checked_in, 0) = 0 then
    new.arrived_at := null;
  end if;
  return new;
end $$;
create trigger card_arrival before update of checked_in on public.cards for each row execute function private.card_arrival();

/** Guest card page: one card by its code, no sign-in. Opening it is recorded (first time and a count). */
create or replace function public.open_card(card_code text) returns setof public.cards
language sql volatile security definer set search_path = '' as $$
  update public.cards set opened_at = coalesce(opened_at, now()), open_count = open_count + 1
  where code = card_code
  returning *;
$$;

/** Guest RSVP from the card page: yes, no or maybe. Returns false when the code is unknown. */
create or replace function public.rsvp(card_code text, answer text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if answer not in ('yes', 'no', 'maybe') then
    raise exception 'answer must be yes, no or maybe' using errcode = '22023';
  end if;
  update public.cards set rsvp = answer, rsvp_at = now(),
    opened_at = coalesce(opened_at, now())   -- answering means the card was seen
  where code = card_code;
  return found;
end $$;

revoke all on function public.open_card(text) from public;
grant execute on function public.open_card(text) to anon, authenticated;

-- ---------------------------------------------------------------- messages to any phone

alter table public.messages add column to_phone text;

-- Same as before, but a message with to_phone goes there (the daily summary has no contact).
create or replace function public.claim_messages(p_channels text[], p_limit integer default 100)
returns table (id text, event_id text, event_name text, channel text, kind text, body text,
               phone text, opted_out boolean, credits integer)
language plpgsql security definer set search_path = '' as $$
declare stuck record;
begin
  for stuck in
    select m.id from public.messages m
    where m.status = 'sending' and m.claimed_at < now() - interval '15 minutes'
    for update skip locked
  loop
    perform public.finish_message(stuck.id, false, 'stopped while sending; not charged', null);
  end loop;

  return query
  with picked as (
    select m.id from public.messages m
    where m.status = 'queued' and m.channel = any (p_channels)
    order by m.created_at, m.id
    for update skip locked
    limit greatest(p_limit, 0)
  ), claimed as (
    update public.messages m
    set status = 'sending', attempts = m.attempts + 1, claimed_at = now()
    from picked where m.id = picked.id
    returning m.*
  )
  select c.id, c.event_id, e.name, c.channel, c.kind, c.body,
         coalesce(nullif(c.to_phone, ''), k.phone),
         case when nullif(c.to_phone, '') is not null then false else coalesce(k.opted_out, false) end,
         c.credits
  from claimed c
  join public.events e on e.id = c.event_id
  left join public.contacts k on k.id = c.contact_id
  order by c.created_at, c.id;
end $$;

revoke all on function public.claim_messages(text[], integer) from public, anon, authenticated;
grant execute on function public.claim_messages(text[], integer) to service_role;

-- ---------------------------------------------------------------- settings

create table public.auto_messages (
  id text primary key,                         -- = event_id: one row per event
  event_id text not null references public.events (id) on delete cascade,
  -- Pledge reminders to everyone with a balance, until the event day.
  reminder_mode text not null default 'off' check (reminder_mode in ('off', 'weekly', 'every_3_days')),
  reminder_channel text not null default 'sms' check (reminder_channel in ('sms', 'whatsapp')),
  reminder_hour integer not null default 10 check (reminder_hour between 0 and 23), -- Tanzania time
  reminder_body text not null default '',
  last_reminder_on date,
  -- "Asante, tumepokea" when a payment is matched to a contributor.
  ack_enabled boolean not null default false,
  ack_channel text not null default 'sms' check (ack_channel in ('sms', 'whatsapp')),
  ack_body text not null default '',
  -- Daily summary to one phone.
  summary_enabled boolean not null default false,
  summary_channel text not null default 'sms' check (summary_channel in ('sms', 'whatsapp')),
  summary_phone text not null default '',
  summary_hour integer not null default 20 check (summary_hour between 0 and 23),
  last_summary_on date,
  last_note text,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  check (id = event_id),
  check (not summary_enabled or summary_phone ~ '^\+[0-9]{9,15}$')
);

create trigger keep_event_id before update on public.auto_messages for each row execute function private.keep_event_id();

alter table public.auto_messages enable row level security;
revoke all on public.auto_messages from anon, authenticated;
grant select, insert, update, delete on public.auto_messages to authenticated;

create policy auto_messages_read on public.auto_messages for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
create policy auto_messages_create on public.auto_messages for insert to authenticated
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy auto_messages_update on public.auto_messages for update to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy auto_messages_delete on public.auto_messages for delete to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));

-- ---------------------------------------------------------------- helpers

/** Pledged and paid per contact for one event (paid = matched or in-review payments, as the web app counts). */
create or replace function private.contact_money(p_event_id text)
returns table (contact_id text, pledged bigint, paid bigint)
language sql stable security definer set search_path = '' as $$
  with pledged as (
    select pl.contact_id, sum(pl.amount)::bigint as amount from public.pledges pl where pl.event_id = p_event_id group by 1
  ), paid as (
    select coalesce(pay.contact_id, pl.contact_id) as contact_id, sum(pay.amount)::bigint as amount
    from public.payments pay left join public.pledges pl on pl.id = pay.pledge_id
    where pay.event_id = p_event_id and pay.status <> 'unmatched' and coalesce(pay.contact_id, pl.contact_id) is not null
    group by 1
  )
  select coalesce(a.contact_id, b.contact_id), coalesce(a.amount, 0), coalesce(b.amount, 0)
  from pledged a full join paid b on b.contact_id = a.contact_id;
$$;

/** Swahili one-line summary of an event for one Tanzania-time day. */
create or replace function private.event_summary(p_event_id text, p_day date) returns text
language sql stable security definer set search_path = '' as $$
  with ev as (select * from public.events where id = p_event_id),
  money as (select coalesce(sum(pledged), 0)::bigint as pledged, coalesce(sum(paid), 0)::bigint as paid
            from private.contact_money(p_event_id)),
  today as (
    select count(*) as n, coalesce(sum(amount), 0)::bigint as amount from public.payments
    where event_id = p_event_id and status <> 'unmatched'
      and (case when received_at ~ '^\d{4}-\d{2}-\d{2}' then left(received_at, 10)::date
                else (created_at at time zone 'Africa/Dar_es_Salaam')::date end) = p_day
  ),
  guests as (
    select count(*) as cards, count(*) filter (where opened_at is not null) as opened,
           count(*) filter (where rsvp = 'yes') as yes, count(*) filter (where rsvp = 'maybe') as maybe,
           count(*) filter (where rsvp = 'no') as no, coalesce(sum(checked_in), 0) as came
    from public.cards where event_id = p_event_id
  )
  select format('%s, %s. Leo: %s (malipo %s). Jumla: %s kati ya ahadi %s, salio %s.',
      ev.name, private.display_date(p_day::text), private.tzs(today.amount), today.n,
      private.tzs(money.paid), private.tzs(money.pledged), private.tzs(greatest(0, money.pledged - money.paid)))
    || case when guests.cards > 0 then format(' Kadi %s: zimefunguliwa %s, watakuja %s, labda %s, hawaji %s.',
      guests.cards, guests.opened, guests.yes, guests.maybe, guests.no)
      || case when guests.came > 0 then format(' Wamefika %s.', guests.came) else '' end
    else '' end
  from ev, money, today, guests;
$$;

-- ---------------------------------------------------------------- acknowledgements

/** After a payment is matched: queue one "received, thank you" per payment, if the event turned it on. */
create or replace function private.ack_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_messages;
  who text;
  ev public.events;
  k public.contacts;
  m record;
begin
  if new.status <> 'matched' or (tg_op = 'UPDATE' and old.status = 'matched') then return new; end if;
  select * into a from public.auto_messages where event_id = new.event_id;
  if not found or not a.ack_enabled or coalesce(a.ack_body, '') = '' then return new; end if;
  who := coalesce(new.contact_id, (select contact_id from public.pledges where id = new.pledge_id));
  if who is null then return new; end if;
  select * into k from public.contacts where id = who;
  if not found or coalesce(k.opted_out, false) or coalesce(k.phone, '') = '' then return new; end if;
  select * into ev from public.events where id = new.event_id;
  if ev.status <> 'active' then return new; end if;
  select * into m from private.contact_money(new.event_id) cm where cm.contact_id = who;
  begin
    perform private.enqueue_messages(new.event_id, a.ack_channel, 'acknowledgement', jsonb_build_array(jsonb_build_object(
      'contact_id', who, 'dedupe_key', 'ack:' || new.id,
      'body', private.fill_template(replace(a.ack_body, '{amount}', private.tzs(new.amount)), a.ack_channel,
                                    k.name, ev.name, ev.date, coalesce(m.pledged, 0), coalesce(m.paid, 0), null))));
  exception when others then
    -- Never block recording a payment; say why on the settings row.
    update public.auto_messages set last_note = left('Acknowledgement not sent: ' || sqlerrm, 300), last_run_at = now()
      where id = a.id;
  end;
  return new;
end $$;

create trigger ack_payment after insert or update of status on public.payments
  for each row execute function private.ack_payment();

-- ---------------------------------------------------------------- reminders and summary (hourly)

/** Reminder items for one event: everyone with a phone, not opted out, who still owes on a pledge. */
create or replace function private.reminder_items(a public.auto_messages, p_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'contact_id', c.id,
      'dedupe_key', 'reminder:' || c.id || ':' || p_day,
      'body', private.fill_template(a.reminder_body, a.reminder_channel, c.name, e.name, e.date, m.pledged, m.paid, null)
    ) order by c.name, c.id), '[]'::jsonb)
  from private.contact_money(a.event_id) m
  join public.contacts c on c.id = m.contact_id
  join public.events e on e.id = a.event_id
  where m.pledged > m.paid and coalesce(c.opted_out, false) = false and coalesce(c.phone, '') <> '';
$$;

/** Runs one event's reminders and summary if they are due at p_now. Returns messages queued. */
create or replace function private.run_auto_messages_for(p_event_id text, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_messages;
  ev public.events;
  local_ts timestamp := p_now at time zone 'Africa/Dar_es_Salaam';
  today date := (p_now at time zone 'Africa/Dar_es_Salaam')::date;
  event_day date;
  gap integer;
  items jsonb;
  n integer := 0;
  notes text[] := '{}';
begin
  select * into a from public.auto_messages where event_id = p_event_id for update;
  if not found then return 0; end if;
  select * into ev from public.events where id = p_event_id;
  if ev.status <> 'active' then return 0; end if;
  event_day := nullif(left(ev.date, 10), '')::date;

  -- Reminders: on schedule, from the set hour, only up to the event day.
  if a.reminder_mode <> 'off' and coalesce(a.reminder_body, '') <> '' and extract(hour from local_ts) >= a.reminder_hour
     and (event_day is null or today <= event_day) then
    gap := case a.reminder_mode when 'weekly' then 7 else 3 end;
    if a.last_reminder_on is null or today - a.last_reminder_on >= gap then
      items := private.reminder_items(a, today);
      begin
        if jsonb_array_length(items) > 0 then
          perform private.enqueue_messages(p_event_id, a.reminder_channel, 'reminder', items);
        end if;
        n := n + jsonb_array_length(items);
        update public.auto_messages set last_reminder_on = today where id = a.id;
        notes := notes || format('%s reminders queued', jsonb_array_length(items));
      exception when sqlstate 'P0001' then
        if sqlerrm <> 'insufficient_credits' then raise; end if;
        notes := notes || format('%s reminders waiting: not enough %s credits', jsonb_array_length(items),
                                 case when a.reminder_channel = 'sms' then 'SMS' else 'WhatsApp' end);
      end;
    end if;
  end if;

  -- Daily summary to one phone, once a day from the set hour.
  if a.summary_enabled and a.summary_phone <> '' and extract(hour from local_ts) >= a.summary_hour
     and (a.last_summary_on is null or a.last_summary_on < today) then
    begin
      perform private.queue_summary(a, today);
      n := n + 1;
      update public.auto_messages set last_summary_on = today where id = a.id;
      notes := notes || 'summary queued'::text;
    exception when sqlstate 'P0001' then
      if sqlerrm <> 'insufficient_credits' then raise; end if;
      notes := notes || 'summary waiting: not enough credits'::text;
    end;
  end if;

  if array_length(notes, 1) > 0 then
    update public.auto_messages set last_run_at = p_now, last_note = array_to_string(notes, '; ') where id = a.id;
  end if;
  return n;
end $$;

/** Queues the day's summary to the chosen phone (once per day per event). */
create or replace function private.queue_summary(a public.auto_messages, p_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare key text := 'summary:' || p_day;
begin
  perform private.enqueue_messages(a.event_id, a.summary_channel, 'summary', jsonb_build_array(jsonb_build_object(
    'contact_id', '_summary', 'dedupe_key', key, 'body', private.event_summary(a.event_id, p_day))));
  update public.messages set to_phone = a.summary_phone where event_id = a.event_id and dedupe_key = key and to_phone is null;
end $$;

/** Hourly job over every event that turned something on. Returns messages queued. */
create or replace function private.run_auto_messages(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select a.event_id from public.auto_messages a join public.events e on e.id = a.event_id
    where e.status = 'active' and (a.reminder_mode <> 'off' or a.summary_enabled)
  loop
    begin
      n := n + private.run_auto_messages_for(r.event_id, p_now);
    exception when others then
      update public.auto_messages set last_run_at = p_now, last_note = left('Could not queue: ' || sqlerrm, 300) where event_id = r.event_id;
    end;
  end loop;
  return n;
end $$;

/** "Send a test summary now" from Settings (counts as a message, not as the day's summary). */
create or replace function public.send_summary_now(p_event_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_messages;
  today date := (now() at time zone 'Africa/Dar_es_Salaam')::date;
  key text := 'summary_test:' || replace(gen_random_uuid()::text, '-', '');
begin
  if not (private.is_super_admin() or (private.is_member(p_event_id) and private.event_open(p_event_id))) then
    raise exception 'Only the committee of an open event can send the summary' using errcode = '42501';
  end if;
  select * into a from public.auto_messages where event_id = p_event_id;
  if not found or a.summary_phone !~ '^\+[0-9]{9,15}$' then
    raise exception 'summary_phone_missing' using errcode = '22023';
  end if;
  perform private.enqueue_messages(p_event_id, a.summary_channel, 'summary', jsonb_build_array(jsonb_build_object(
    'contact_id', '_summary', 'dedupe_key', key, 'body', private.event_summary(p_event_id, today))));
  update public.messages set to_phone = a.summary_phone where event_id = p_event_id and dedupe_key = key;
  return private.event_summary(p_event_id, today);
end $$;

revoke all on function private.card_arrival(), private.contact_money(text), private.event_summary(text, date),
  private.ack_payment(), private.reminder_items(public.auto_messages, date), private.run_auto_messages_for(text, timestamptz),
  private.queue_summary(public.auto_messages, date), private.run_auto_messages(timestamptz), public.send_summary_now(text)
  from public, anon, authenticated;
grant execute on function public.send_summary_now(text) to authenticated;
grant execute on function private.run_auto_messages(timestamptz), private.run_auto_messages_for(text, timestamptz) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.auto_messages;
  end if;
end $$;

-- Hourly, ten minutes past (the hours in the settings are Tanzania time).
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron not available: automatic messages schedule not created';
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.unschedule('auto-messages') where exists (select 1 from cron.job where jobname = 'auto-messages');
  perform cron.schedule('auto-messages', '10 * * * *', 'select private.run_auto_messages()');
end $outer$;
