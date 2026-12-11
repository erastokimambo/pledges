-- Venue check-in: ushers on the committee scan a guest card's QR and record how many people came in.
--
-- Each scan is one row in check_ins, keyed by an id the phone makes up before sending. A phone that was
-- offline at the venue replays its queued scans when the signal returns; replaying the same id is a no-op,
-- so nobody is counted twice. cards.checked_in is kept as the running total for the card.

create table public.check_ins (
  id text primary key,                         -- made by the phone, so a replay is harmless
  event_id text not null references public.events (id) on delete cascade,
  card_id text not null references public.cards (id) on delete cascade,
  people integer not null check (people between 1 and 50),
  checked_in_by uuid,
  checked_in_at timestamptz not null default now(),   -- when the usher scanned (may be earlier than created_at)
  created_at timestamptz not null default now()
);
create index check_ins_event_idx on public.check_ins (event_id);
create index check_ins_card_idx on public.check_ins (card_id);

alter table public.check_ins enable row level security;
revoke all on public.check_ins from anon, authenticated;
grant select on public.check_ins to authenticated;
-- Writes only through check_in() / undo_check_in() below, which keep cards.checked_in in step.
create policy check_ins_read on public.check_ins for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));

/**
 * Records one scan. Returns the card's state after it:
 *   { status: 'ok' | 'repeat' | 'over' | 'unknown', card_id, guest_name, headcount, checked_in }
 * 'repeat' means this op_id was already recorded (an offline replay); 'over' means it was recorded
 * but the card now has more people in than it allows (the usher was warned on the phone).
 * Only the committee of the card's event may check in, and only while the event is open.
 */
create or replace function public.check_in(op_id text, card_code text, people integer default 1, scanned_at timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.cards;
  st text := 'ok';
begin
  select * into c from public.cards where code = upper(trim(card_code)) for update;
  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;
  if not (private.is_super_admin() or private.is_member(c.event_id)) then
    raise exception 'Only the event committee can check guests in' using errcode = '42501';
  end if;
  if not private.event_open(c.event_id) then
    raise exception 'This event is closed' using errcode = '42501';
  end if;
  if people is null or people < 1 or people > 50 then
    raise exception 'people must be between 1 and 50' using errcode = '22023';
  end if;

  if exists (select 1 from public.check_ins where id = op_id) then
    st := 'repeat';
  else
    insert into public.check_ins (id, event_id, card_id, people, checked_in_by, checked_in_at)
      values (op_id, c.event_id, c.id, people, auth.uid(), coalesce(least(scanned_at, now()), now()));
    update public.cards set checked_in = checked_in + people where id = c.id returning * into c;
    if c.checked_in > c.headcount then st := 'over'; end if;
  end if;

  return jsonb_build_object('status', st, 'card_id', c.id, 'guest_name', c.guest_name,
    'headcount', c.headcount, 'checked_in', c.checked_in);
end $$;

/** Takes back one scan (a mistaken tap). Returns the card's new total, or null when op_id is unknown. */
create or replace function public.undo_check_in(op_id text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  ci public.check_ins;
  total integer;
begin
  select * into ci from public.check_ins where id = op_id;
  if not found then return null; end if;
  if not (private.is_super_admin() or private.is_member(ci.event_id)) then
    raise exception 'Only the event committee can undo a check-in' using errcode = '42501';
  end if;
  if not private.event_open(ci.event_id) then
    raise exception 'This event is closed' using errcode = '42501';
  end if;
  delete from public.check_ins where id = op_id;
  update public.cards set checked_in = greatest(0, checked_in - ci.people) where id = ci.card_id
    returning checked_in into total;
  return total;
end $$;

revoke all on function public.check_in(text, text, integer, timestamptz), public.undo_check_in(text) from public;
grant execute on function public.check_in(text, text, integer, timestamptz), public.undo_check_in(text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.check_ins;
  end if;
end $$;
