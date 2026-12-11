-- Pledges core schema on Supabase (Postgres), replacing Firestore + firestore.rules.
--
-- One table per former Firestore collection, same text ids (so card links and imports keep working),
-- snake_case columns (the web DataStore maps them to the camelCase fields in web/src/domain/types.ts).
-- Every rule in the old firestore.rules is here as Row-Level Security, plus two guard triggers for the
-- "may not change this column" rules that RLS cannot express. supabase/tests/rls.test.sql proves them.
--
-- Accounts are Supabase Auth users (auth.users). A person is "confirmed" by a confirmed email
-- or a phone number proved by a texted code.

create extension if not exists pgcrypto;

-- Helpers live in a schema the API does not expose.
create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- ---------------------------------------------------------------- who is calling

/** Platform super admins, by confirmed email. Keep in step with web/src/auth/admins.ts (which only shows the menu). */
create or replace function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and lower(u.email) in ('kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com')
  );
$$;

/** A confirmed email or a confirmed phone number. */
create or replace function private.is_verified() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid() and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
  );
$$;

/** The caller's email, only when confirmed (lower case), else null. */
create or replace function private.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;

-- ---------------------------------------------------------------- tables

create table public.events (
  id text primary key,
  name text not null,
  type text not null default 'other',
  date text not null default '',
  venue text not null default '',
  owner_id uuid not null,
  member_ids uuid[] not null default '{}',   -- owner + committee who have joined; what access checks use
  status text not null default 'active' check (status in ('active', 'closed')),
  linked_event_ids text[],
  sms_credits integer not null default 0,
  whatsapp_credits integer not null default 0,
  created_at timestamptz not null default now()
);
create index events_member_ids_idx on public.events using gin (member_ids);

-- Committee members, keyed "<eventId>_<email>" so an invite can be found and claimed by email.
create table public.members (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  user_id uuid,
  email text not null,
  name text not null default '',
  role text not null default 'member' check (role in ('owner', 'chairperson', 'treasurer', 'secretary', 'member')),
  created_at timestamptz not null default now()
);
create index members_event_idx on public.members (event_id);
create index members_email_idx on public.members (lower(email));

create table public.contacts (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  name text not null,
  phone text not null default '',
  "group" text not null default 'other',
  notes text,
  import_batch_id text,
  opted_out boolean,
  created_at timestamptz not null default now()
);
create index contacts_event_idx on public.contacts (event_id, import_batch_id);

create table public.pledges (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  contact_id text not null,
  amount bigint not null,
  pledged_on text not null default '',
  due_on text,
  import_batch_id text,
  created_at timestamptz not null default now()
);
create index pledges_event_idx on public.pledges (event_id, import_batch_id);

create table public.payments (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  pledge_id text,
  contact_id text,
  amount bigint not null,
  method text not null default 'other',
  reference text,
  payer_name text,
  payer_phone text,
  received_at text not null default '',
  status text not null default 'unmatched',
  source text not null default 'manual',
  raw_text text,
  recorded_by uuid,
  created_at timestamptz not null default now()
);
create index payments_event_idx on public.payments (event_id);

create table public.budget_items (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  category text not null default 'other',
  description text not null default '',
  vendor text,
  agreed_amount bigint not null default 0,
  paid_amount bigint not null default 0,
  balance_due_on text,
  import_batch_id text,
  created_at timestamptz not null default now()
);
create index budget_items_event_idx on public.budget_items (event_id);

-- Invitation cards. The id is the card's unguessable code. Guests reach one card only through
-- get_card(code) and rsvp(code, answer) below; nobody can list cards without being on the committee.
create table public.cards (
  id text primary key check (id = code),
  event_id text not null references public.events (id) on delete cascade,
  contact_id text not null,
  type text not null default 'single',
  headcount integer not null default 1,
  code text not null unique,
  side text,
  rsvp text check (rsvp in ('yes', 'no', 'pending')),
  checked_in integer not null default 0,
  guest_name text,
  event_name text,
  event_date text,
  venue text,
  created_at timestamptz not null default now()
);
create index cards_event_idx on public.cards (event_id);

create table public.messages (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  contact_id text not null,
  channel text not null check (channel in ('sms', 'whatsapp')),
  kind text not null default 'other',
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index messages_event_idx on public.messages (event_id);
create index messages_queued_idx on public.messages (created_at) where status = 'queued';

-- Audit trail. event_id is '_platform' for platform-level actions, so it has no foreign key.
create table public.audit (
  id text primary key,
  event_id text not null,
  actor_id uuid,
  action text not null,
  target text not null default '',
  created_at timestamptz not null default now()
);
create index audit_event_idx on public.audit (event_id);

-- Site-wide settings shown on the public site, e.g. key 'pricing' (PR #10).
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- event helpers (need the tables)

create or replace function private.is_member(eid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and exists (select 1 from public.events e where e.id = eid and auth.uid() = any (e.member_ids));
$$;

create or replace function private.event_open(eid text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = eid and e.status = 'active');
$$;

-- ---------------------------------------------------------------- guard triggers

-- Committee may edit an event and spend credits, but never change its owner, reopen/close it,
-- or add credits. Super admins (and the service role used by Edge Functions) may.
create or replace function private.events_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_super_admin() then return new; end if;
  if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
     or new.status is distinct from old.status or new.created_at is distinct from old.created_at then
    raise exception 'Only a super admin can change an event''s owner, status or creation time' using errcode = '42501';
  end if;
  if new.sms_credits > old.sms_credits or new.whatsapp_credits > old.whatsapp_credits then
    raise exception 'Only a super admin can add message credits' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger events_guard before update on public.events for each row execute function private.events_guard();

-- A row never moves to another event.
create or replace function private.keep_event_id() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.event_id is distinct from old.event_id then
    raise exception 'event_id cannot change' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger keep_event_id before update on public.members for each row execute function private.keep_event_id();
create trigger keep_event_id before update on public.contacts for each row execute function private.keep_event_id();
create trigger keep_event_id before update on public.pledges for each row execute function private.keep_event_id();
create trigger keep_event_id before update on public.payments for each row execute function private.keep_event_id();
create trigger keep_event_id before update on public.budget_items for each row execute function private.keep_event_id();
create trigger keep_event_id before update on public.cards for each row execute function private.keep_event_id();

-- ---------------------------------------------------------------- access

alter table public.events enable row level security;
alter table public.members enable row level security;
alter table public.contacts enable row level security;
alter table public.pledges enable row level security;
alter table public.payments enable row level security;
alter table public.budget_items enable row level security;
alter table public.cards enable row level security;
alter table public.messages enable row level security;
alter table public.audit enable row level security;
alter table public.settings enable row level security;

revoke all on public.events, public.members, public.contacts, public.pledges, public.payments,
  public.budget_items, public.cards, public.messages, public.audit, public.settings from anon, authenticated;
grant select, insert, update, delete on public.events, public.members, public.contacts, public.pledges,
  public.payments, public.budget_items, public.cards to authenticated;
grant select, insert on public.messages, public.audit to authenticated;
grant select on public.settings to anon, authenticated;
grant insert, update, delete on public.settings to authenticated;

-- events
create policy events_read on public.events for select to authenticated
  using (private.is_super_admin() or auth.uid() = any (member_ids));
create policy events_create on public.events for insert to authenticated
  with check (
    private.is_verified()
    and owner_id = auth.uid()
    and member_ids = array[auth.uid()]
    and status = 'active'
    and sms_credits = 0 and whatsapp_credits = 0
  );
create policy events_update on public.events for update to authenticated
  using (private.is_super_admin() or auth.uid() = any (member_ids))
  with check (private.is_super_admin() or private.is_member(id));
create policy events_delete on public.events for delete to authenticated
  using (private.is_super_admin());

-- members
create policy members_read on public.members for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id) or lower(email) = private.my_email());
create policy members_create on public.members for insert to authenticated
  with check (
    private.is_super_admin()
    or (private.is_member(event_id) and id = event_id || '_' || lower(email))
    -- The owner's own record right after creating the event.
    or (role = 'owner' and user_id = auth.uid()
        and exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()))
  );
create policy members_update on public.members for update to authenticated
  using (private.is_super_admin() or private.is_member(event_id))
  with check (private.is_super_admin() or private.is_member(event_id));
create policy members_delete on public.members for delete to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and role <> 'owner'));

-- cards (committee only; guests use get_card / rsvp)
create policy cards_read on public.cards for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
create policy cards_create on public.cards for insert to authenticated
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy cards_update on public.cards for update to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy cards_delete on public.cards for delete to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));

-- contacts, pledges, payments, budget_items: committee of an open event
do $$
declare t text;
begin
  foreach t in array array['contacts', 'pledges', 'payments', 'budget_items'] loop
    execute format($p$create policy %1$s_read on public.%1$s for select to authenticated
      using (private.is_super_admin() or private.is_member(event_id))$p$, t);
    execute format($p$create policy %1$s_create on public.%1$s for insert to authenticated
      with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$s for update to authenticated
      using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))
      with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))$p$, t);
    execute format($p$create policy %1$s_delete on public.%1$s for delete to authenticated
      using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))$p$, t);
  end loop;
end $$;

-- messages and audit: read and add only (the send job updates messages with the service role)
create policy messages_read on public.messages for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
create policy messages_create on public.messages for insert to authenticated
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id) and status = 'queued'));
create policy audit_read on public.audit for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
create policy audit_create on public.audit for insert to authenticated
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id) and actor_id = auth.uid()));

-- settings: anyone reads, super admins write
create policy settings_read on public.settings for select to anon, authenticated using (true);
create policy settings_write on public.settings for insert to authenticated with check (private.is_super_admin());
create policy settings_update on public.settings for update to authenticated
  using (private.is_super_admin()) with check (private.is_super_admin());
create policy settings_delete on public.settings for delete to authenticated using (private.is_super_admin());

-- ---------------------------------------------------------------- public functions (RPC)

/** Guest card page: one card by its code, no sign-in. */
create or replace function public.get_card(card_code text) returns setof public.cards
language sql stable security definer set search_path = '' as $$
  select * from public.cards where code = card_code limit 1;
$$;

/** Guest RSVP from the card page. Returns false when the code is unknown. */
create or replace function public.rsvp(card_code text, answer text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if answer not in ('yes', 'no') then
    raise exception 'answer must be yes or no' using errcode = '22023';
  end if;
  update public.cards set rsvp = answer where code = card_code;
  return found;
end $$;

/** Join every event this confirmed email was invited to. Returns how many were joined. */
create or replace function public.claim_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mail text := private.my_email();
  n integer := 0;
  m record;
begin
  if me is null or mail is null then return 0; end if;
  for m in select id, event_id from public.members where lower(email) = mail and user_id is null loop
    update public.members set user_id = me where id = m.id;
    update public.events set member_ids = array_append(member_ids, me)
      where id = m.event_id and not (me = any (member_ids));
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.get_card(text), public.rsvp(text, text), public.claim_invites() from public;
grant execute on function public.get_card(text), public.rsvp(text, text) to anon, authenticated;
grant execute on function public.claim_invites() to authenticated;
revoke all on all functions in schema private from public;
grant execute on all functions in schema private to anon, authenticated;

-- ---------------------------------------------------------------- live updates

-- The web app's subscribe() listens through Supabase Realtime, which applies the policies above.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.events, public.members, public.contacts, public.pledges, public.payments,
      public.budget_items, public.cards, public.messages, public.audit, public.settings;
  end if;
end $$;
