-- Committee meetings: schedule a meeting, record who came, take minutes, track action items.
-- Same access as the rest of an event's data: the committee reads it, and edits it while the event is open.

create table public.meetings (
  id text primary key,
  event_id text not null references public.events (id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  place text not null default '',            -- a hall, a home, or a video-call link
  agenda text not null default '',
  minutes text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled')),
  attendee_ids text[] not null default '{}', -- members.id of those present
  -- [{ id, text, ownerId (members.id), due (YYYY-MM-DD), done }]
  actions jsonb not null default '[]'::jsonb check (jsonb_typeof(actions) = 'array'),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index meetings_event_idx on public.meetings (event_id, starts_at);

create trigger keep_event_id before update on public.meetings for each row execute function private.keep_event_id();

alter table public.meetings enable row level security;
revoke all on public.meetings from anon, authenticated;
grant select, insert, update, delete on public.meetings to authenticated;

create policy meetings_read on public.meetings for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id));
create policy meetings_create on public.meetings for insert to authenticated
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy meetings_update on public.meetings for update to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)))
  with check (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));
create policy meetings_delete on public.meetings for delete to authenticated
  using (private.is_super_admin() or (private.is_member(event_id) and private.event_open(event_id)));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.meetings;
  end if;
end $$;
