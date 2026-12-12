-- Client feedback (12 Dec 2026): event lifetime and archiving, a Manager role, venue location on cards,
-- and guests' wishes on their card page.
--
-- 1. Archiving. An event stays active until 3 months after its date. It is never archived by itself:
--    a daily job reminds the owner by SMS (free, not from the event's credits) and the app shows the
--    reminder to the owner, managers and super admins. The owner or a manager archives it with one tap
--    (archive_event) and can bring it back (restore_event). Archived = status 'closed' (the read-only state
--    that already existed): every write policy checks private.event_open(), so nothing changes in it.
-- 2. Managers. A committee member with the 'manager' role can do what the owner does: manage the committee
--    and roles, change the event's details and venue, archive and restore. Other committee members keep their
--    day-to-day access (contributors, pledges, payments, budget, cards, messages, check-in) but can no longer
--    change the committee or the event's details. The plan sets how many managers an event may have
--    (limits.managers; defaults Free 1, Event 5, Plus unlimited). Deleting an event for good stays owner-only.
-- 3. Venue location. events.venue_url (an https map link) is copied onto the event's cards, and the cards
--    now follow the event when its name, date, venue or link change.
-- 4. Wishes. A guest leaves a wish or message from their card link (leave_wish). The committee reads them;
--    the owner and managers hide or delete them. A guest who asks to be forgotten loses their wishes too.
-- supabase/tests/archive_managers_wishes.test.sql proves the rules.

-- ---------------------------------------------------------------- columns

alter table public.events
  add column venue_url text not null default '' check (venue_url = '' or venue_url ~ '^https://[^\s]+$'),
  add column archived_at timestamptz,
  add column archive_reminded_at timestamptz;

alter table public.cards add column venue_url text;

alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check
  check (role in ('owner', 'manager', 'chairperson', 'treasurer', 'secretary', 'member'));
alter table public.members drop constraint if exists members_roles_check;
alter table public.members add constraint members_roles_check
  check (array_to_string(roles, ',') ~ '^((owner|manager|chairperson|treasurer|secretary|member|c_[a-z0-9]{1,24})(,|$))*$');

-- ---------------------------------------------------------------- who manages an event

/** The event's owner, one of its managers, or a super admin. */
create or replace function private.can_manage(eid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    private.is_super_admin()
    or exists (select 1 from public.events e where e.id = eid and e.owner_id = auth.uid())
    or exists (select 1 from public.members m
               where m.event_id = eid and m.user_id = auth.uid()
                 and (m.role = 'manager' or 'manager' = any (m.roles)))
  );
$$;

/** The last day an event stays active: 3 months after its date (null when it has no date). */
create or replace function private.archive_due_on(event_date text) returns date
language sql immutable set search_path = '' as $$
  select case when event_date ~ '^\d{4}-\d{2}-\d{2}$' then (event_date::date + interval '3 months')::date end;
$$;

-- ---------------------------------------------------------------- committee: owner and managers only

drop policy if exists members_create on public.members;
create policy members_create on public.members for insert to authenticated
  with check (
    private.can_manage(event_id)
    and role <> 'owner' and not ('owner' = any (roles))
    and ((email <> '' and id = event_id || '_' || lower(email))
      or (phone ~ '^\+[0-9]{8,15}$' and id = event_id || '_' || phone)
      or private.is_super_admin())
    -- The owner's own record right after creating the event is the next policy.
  );
create policy members_create_owner on public.members for insert to authenticated
  with check (role = 'owner' and user_id = auth.uid()
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()));

drop policy if exists members_update on public.members;
create policy members_update on public.members for update to authenticated
  using (private.can_manage(event_id))
  with check (private.can_manage(event_id));

drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete to authenticated
  using (private.can_manage(event_id) and role <> 'owner');

/** Nobody makes themselves or anyone else the owner by editing a member row; the owner row keeps its role. */
create or replace function private.members_owner_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_super_admin() then return new; end if;
  if (old.role = 'owner') is distinct from (new.role = 'owner')
     or ('owner' = any (old.roles)) is distinct from ('owner' = any (new.roles)) then
    raise exception 'The owner role cannot be given or taken here' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger members_owner_guard before update on public.members for each row execute function private.members_owner_guard();

-- How many managers the plan allows (limits.managers). Built-in defaults: Free 1, Event 5, Plus unlimited.
create or replace function private.default_limits(p text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p
    when 'free'  then '{"contributors": 50,   "committee": 2,    "managers": 1,    "sms": 20,  "cards": false, "smsMatching": false, "export": false}'::jsonb
    when 'event' then '{"contributors": 300,  "committee": 10,   "managers": 5,    "sms": 200, "cards": true,  "smsMatching": true,  "export": true}'::jsonb
    when 'plus'  then '{"contributors": null, "committee": null, "managers": null, "sms": 600, "cards": true,  "smsMatching": true,  "export": true}'::jsonb
  end;
$$;

create or replace function private.managers_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not (new.role = 'manager' or 'manager' = any (new.roles)) then return new; end if;
  if tg_op = 'UPDATE' and (old.role = 'manager' or 'manager' = any (old.roles)) then return new; end if;
  perform 1 from public.events where id = new.event_id for update;
  if private.over_limit(new.event_id, 'managers',
       (select count(*) from public.members m
         where m.event_id = new.event_id and m.id <> new.id and (m.role = 'manager' or 'manager' = any (m.roles)))) then
    raise exception 'plan_limit:managers' using errcode = 'P0001',
      hint = 'This event''s plan allows ' || (private.event_limits(new.event_id) ->> 'managers') || ' managers. Upgrade to add more.';
  end if;
  return new;
end $$;
create trigger managers_limit before insert or update of role, roles on public.members
  for each row execute function private.managers_limit();

-- ---------------------------------------------------------------- event details: owner and managers only

create or replace function private.events_manage_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_super_admin() then return new; end if;
  if new.archived_at is distinct from old.archived_at or new.archive_reminded_at is distinct from old.archive_reminded_at then
    raise exception 'Archive the event with archive_event()' using errcode = '42501';
  end if;
  if private.can_manage(old.id) then return new; end if;
  if new.name is distinct from old.name or new.type is distinct from old.type or new.date is distinct from old.date
     or new.venue is distinct from old.venue or new.venue_url is distinct from old.venue_url
     or new.custom_roles is distinct from old.custom_roles or new.linked_event_ids is distinct from old.linked_event_ids then
    raise exception 'Only the owner or a manager can change the event''s details' using errcode = '42501';
  end if;
  -- Joining by invite (claim_invites) adds yourself; any other change to who is in the event is for managers.
  if new.member_ids is distinct from old.member_ids
     and not (new.member_ids = array_append(old.member_ids, auth.uid()) and not (auth.uid() = any (old.member_ids))
              and exists (select 1 from public.members m where m.event_id = old.id and m.user_id = auth.uid())) then
    raise exception 'Only the owner or a manager can change who is in the event' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger events_manage_guard before update on public.events for each row execute function private.events_manage_guard();

-- Cards carry the event's name, date, venue and map link for the public card page: keep them in step.
create or replace function private.cards_follow_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.name is distinct from old.name or new.date is distinct from old.date
     or new.venue is distinct from old.venue or new.venue_url is distinct from old.venue_url then
    update public.cards
      set event_name = new.name, event_date = new.date, venue = new.venue, venue_url = nullif(new.venue_url, '')
      where event_id = new.id;
  end if;
  return new;
end $$;
create trigger cards_follow_event after update on public.events for each row execute function private.cards_follow_event();

-- ---------------------------------------------------------------- archive and restore

/** Runs fn's status change without the caller's identity (events_guard lets only super admins change status). */
create or replace function private.set_event_archived(p_event_id text, archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare claims text; sub text;
begin
  claims := current_setting('request.jwt.claims', true);
  sub := current_setting('request.jwt.claim.sub', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if archived then
    update public.events set status = 'closed', archived_at = now() where id = p_event_id;
  else
    -- Restored after its time: no new reminder for 30 days.
    update public.events set status = 'active', archived_at = null,
      archive_reminded_at = case when private.archive_due_on(date) <= (now() at time zone 'Africa/Dar_es_Salaam')::date then now() else null end
      where id = p_event_id;
  end if;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
end $$;
revoke all on function private.set_event_archived(text, boolean) from public, anon, authenticated;

/** Owner or manager: archive the event (read-only, off the active list, can be restored). */
create or replace function public.archive_event(p_event_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  if not private.can_manage(p_event_id) then
    raise exception 'Only the owner or a manager can archive this event' using errcode = '42501';
  end if;
  perform private.set_event_archived(p_event_id, true);
  insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), p_event_id, auth.uid(), 'archive_event', '');
end $$;

/** Owner or manager: bring an archived event back. */
create or replace function public.restore_event(p_event_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.events where id = p_event_id) then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  if not private.can_manage(p_event_id) then
    raise exception 'Only the owner or a manager can restore this event' using errcode = '42501';
  end if;
  perform private.set_event_archived(p_event_id, false);
  insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), p_event_id, auth.uid(), 'restore_event', '');
end $$;

revoke all on function public.archive_event(text), public.restore_event(text) from public, anon;
grant execute on function public.archive_event(text), public.restore_event(text) to authenticated;

/**
 * Daily: events still active 3 months after their date get one reminder SMS to the owner's phone
 * (free: credits 0, not taken from the event), then again every 30 days until archived. Never archives.
 * Returns how many events were reminded.
 */
create or replace function private.run_archive_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  today date := (p_now at time zone 'Africa/Dar_es_Salaam')::date;
  e record;
  n integer := 0;
begin
  for e in
    select ev.id, ev.name, ev.date, '+' || u.phone as phone
    from public.events ev
    left join auth.users u on u.id = ev.owner_id and u.phone is not null and u.phone <> '' and u.phone_confirmed_at is not null
    where ev.status = 'active'
      and private.archive_due_on(ev.date) <= today
      and (ev.archive_reminded_at is null or ev.archive_reminded_at < p_now - interval '30 days')
    for update of ev skip locked
  loop
    if e.phone is not null then
      insert into public.messages (id, event_id, contact_id, channel, kind, body, status, credits, dedupe_key, to_phone)
      values (replace(gen_random_uuid()::text, '-', ''), e.id, '_owner', 'sms', 'archive_reminder',
        'Pledges: "' || left(e.name, 40) || '" ilifanyika ' || private.display_date(e.date)
          || '. Ifungue uiweke kwenye kumbukumbu (Archive). / Open it and tap Archive.',
        'queued', 0, 'archive_reminder:' || to_char(today, 'YYYY-MM-DD'), e.phone)
      on conflict do nothing;
    end if;
    update public.events set archive_reminded_at = p_now where id = e.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.run_archive_reminders(timestamptz) from public, anon, authenticated;
grant execute on function private.run_archive_reminders(timestamptz) to service_role;

-- 07:00 Tanzania time (04:00 UTC) every day.
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron not available: archive reminder schedule not created';
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.unschedule('archive-reminders') where exists (select 1 from cron.job where jobname = 'archive-reminders');
  perform cron.schedule('archive-reminders', '0 4 * * *', 'select private.run_archive_reminders()');
end $outer$;

-- ---------------------------------------------------------------- wishes

create table public.wishes (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  event_id text not null references public.events (id) on delete cascade,
  card_id text not null references public.cards (id) on delete cascade,
  guest_name text not null default '',
  body text not null check (char_length(body) between 1 and 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index wishes_event_idx on public.wishes (event_id, created_at);
create index wishes_card_idx on public.wishes (card_id);

alter table public.wishes enable row level security;
revoke all on public.wishes from anon, authenticated;
grant select, update, delete on public.wishes to authenticated;
create policy wishes_read on public.wishes for select to authenticated
  using (private.can_read_all() or private.is_member(event_id));
create policy wishes_update on public.wishes for update to authenticated
  using (private.can_manage(event_id)) with check (private.can_manage(event_id));
create policy wishes_delete on public.wishes for delete to authenticated
  using (private.can_manage(event_id));
-- No insert policy: guests write through leave_wish().

/** Moderation only shows or hides a wish; its words, author and event stay as written. */
create or replace function private.wishes_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id or new.event_id is distinct from old.event_id or new.card_id is distinct from old.card_id
     or new.guest_name is distinct from old.guest_name or new.body is distinct from old.body or new.created_at is distinct from old.created_at then
    raise exception 'A wish can only be hidden or shown' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger wishes_guard before update on public.wishes for each row execute function private.wishes_guard();

/** A guest leaves a wish from their card link. At most 5 per card, 500 characters each, while the event is active. */
create or replace function public.leave_wish(card_code text, message text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  txt text := btrim(regexp_replace(coalesce(message, ''), '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g'));
  new_id text;
begin
  if txt = '' then raise exception 'empty_wish' using errcode = '22023'; end if;
  if char_length(txt) > 500 then raise exception 'wish_too_long' using errcode = '22023'; end if;
  select k.id, k.event_id, coalesce(k.guest_name, '') as guest_name into c from public.cards k where k.code = card_code;
  if not found then raise exception 'card_not_found' using errcode = 'P0002'; end if;
  if not private.event_open(c.event_id) then raise exception 'event_archived' using errcode = '42501'; end if;
  perform 1 from public.cards where id = c.id for update;
  if (select count(*) from public.wishes w where w.card_id = c.id) >= 5 then
    raise exception 'too_many_wishes' using errcode = 'P0001';
  end if;
  insert into public.wishes (event_id, card_id, guest_name, body) values (c.event_id, c.id, c.guest_name, txt)
    returning id into new_id;
  return new_id;
end $$;

/** The wishes this card's guest left, newest first, for their own card page. */
create or replace function public.card_wishes(card_code text)
returns table (id text, body text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.id, w.body, w.created_at from public.wishes w join public.cards k on k.id = w.card_id
  where k.code = card_code order by w.created_at desc;
$$;

revoke all on function public.leave_wish(text, text), public.card_wishes(text) from public;
grant execute on function public.leave_wish(text, text), public.card_wishes(text) to anon, authenticated;

-- A guest who asks to be forgotten loses their wishes too.
create or replace function public.forget_guest(card_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select id, event_id, contact_id into c from public.cards where code = card_code;
  if not found then return false; end if;
  delete from public.wishes w using public.cards k
    where w.card_id = k.id and k.event_id = c.event_id and k.contact_id = c.contact_id;
  update public.cards set guest_name = null where event_id = c.event_id and contact_id = c.contact_id;
  update public.contacts set name = 'Removed guest', phone = '', notes = null, opted_out = true
    where id = c.contact_id and event_id = c.event_id;
  delete from public.messages where event_id = c.event_id and contact_id = c.contact_id;
  update public.payments set payer_name = null, payer_phone = null, raw_text = null
    where event_id = c.event_id and contact_id = c.contact_id;
  insert into public.audit (id, event_id, actor_id, action, target)
  values (replace(gen_random_uuid()::text, '-', ''), c.event_id, null, 'guest_removed_details', c.contact_id);
  return true;
end $$;

revoke all on function private.can_manage(text), private.archive_due_on(text) from public;
grant execute on function private.can_manage(text), private.archive_due_on(text), private.default_limits(text) to anon, authenticated;
revoke all on function private.members_owner_guard(), private.managers_limit(), private.events_manage_guard(),
  private.cards_follow_event(), private.wishes_guard() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.wishes;
  end if;
end $$;
