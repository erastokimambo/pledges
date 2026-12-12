-- Committee invites by phone number first (email still works).
-- A member row now has a phone (+255…) or an email, or both. Signing in with that phone joins the event,
-- the same way a confirmed email already does. New phone invites are keyed "<eventId>_<+phone>".

alter table public.members alter column email set default '';
alter table public.members add column if not exists phone text not null default '';
alter table public.members add constraint members_phone_or_email check (phone <> '' or email <> '');
create index if not exists members_phone_idx on public.members (phone) where phone <> '';

/** The signed-in person's confirmed phone in +255… form, or null. Supabase stores it without the +. */
create or replace function private.my_phone() returns text
language sql stable security definer set search_path = '' as $$
  select '+' || u.phone from auth.users u
  where u.id = auth.uid() and u.phone is not null and u.phone <> '' and u.phone_confirmed_at is not null;
$$;

-- An invited person can see their own invite (to accept it) by email or by phone.
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (private.is_super_admin() or private.is_member(event_id)
         or (email <> '' and lower(email) = private.my_email())
         or (phone <> '' and phone = private.my_phone()));

/** Join every event this confirmed email or phone was invited to. Returns how many were joined. */
create or replace function public.claim_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mail text := private.my_email();
  tel text := private.my_phone();
  n integer := 0;
  m record;
begin
  if me is null or (mail is null and tel is null) then return 0; end if;
  for m in select id, event_id from public.members
           where user_id is null
             and ((mail is not null and email <> '' and lower(email) = mail)
               or (tel is not null and phone <> '' and phone = tel)) loop
    update public.members set user_id = me where id = m.id;
    update public.events set member_ids = array_append(member_ids, me)
      where id = m.event_id and not (me = any (member_ids));
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.my_phone() from public;
grant execute on function private.my_phone() to anon, authenticated;
revoke all on function public.claim_invites() from public;
grant execute on function public.claim_invites() to authenticated;

-- Inviting: the row id is "<eventId>_<email>" for an email invite, "<eventId>_<+phone>" for a phone one.
drop policy if exists members_create on public.members;
create policy members_create on public.members for insert to authenticated
  with check (
    private.is_super_admin()
    or (private.is_member(event_id) and (
          (email <> '' and id = event_id || '_' || lower(email))
       or (phone ~ '^\+[0-9]{8,15}$' and id = event_id || '_' || phone)))
    -- The owner's own record right after creating the event.
    or (role = 'owner' and user_id = auth.uid()
        and exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()))
  );
