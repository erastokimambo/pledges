-- Money in that isn't a pledge (hosts' lump sums, other gifts), and a history of payments to vendors.
-- Same access as the rest of an event's data: the committee reads it, and edits it while the event is open.

create table public.money_in (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  amount bigint not null check (amount > 0),
  source text not null default 'hosts' check (source in ('hosts', 'other')),
  from_name text not null default '',
  received_on date not null default current_date,
  method text not null default 'cash',
  reference text,
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index money_in_event_idx on public.money_in (event_id, received_on);

create table public.vendor_payments (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  budget_item_id text not null references public.budget_items (id) on delete cascade,
  amount bigint not null check (amount > 0),
  paid_on date not null default current_date,
  source text not null default 'pledges' check (source in ('pledges', 'hosts')),
  method text not null default 'cash',
  reference text,
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index vendor_payments_item_idx on public.vendor_payments (budget_item_id, paid_on);
create index vendor_payments_event_idx on public.vendor_payments (event_id);

do $$
declare t text;
begin
  foreach t in array array['money_in', 'vendor_payments'] loop
    execute format('create trigger keep_event_id before update on public.%I for each row execute function private.keep_event_id()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_super_admin() or private.is_member(event_id))', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))', t || '_create', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id))) with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))', t || '_delete', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- A vendor payment must point at a budget line of the same event.
create or replace function private.vendor_payment_same_event() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.budget_items b where b.id = new.budget_item_id and b.event_id = new.event_id) then
    raise exception 'budget item % is not in event %', new.budget_item_id, new.event_id;
  end if;
  return new;
end $$;
create trigger vendor_payment_same_event before insert or update on public.vendor_payments
  for each row execute function private.vendor_payment_same_event();
