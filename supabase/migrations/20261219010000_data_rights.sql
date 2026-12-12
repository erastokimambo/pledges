-- Data rights under Tanzania's Personal Data Protection Act (PDPA), spec v1.0 "Account deletion and data export".
--
--   Account deletion  public.request_account_deletion()  needs a 6-digit code typed in the last 10 minutes
--                     (the sign-in code flow: SMS for phone accounts, email code otherwise). The account is closed
--                     at once (the app shows only "cancel deletion") and erased after a 30-day grace period by
--                     the daily job private.purge_deleted_accounts(). Signing in and cancelling stops it.
--   Event deletion    public.delete_event(event)  the owner, with the same fresh code. Immediate.
--   Guest removal     public.forget_guest(code)   anyone holding the private card link: the guest's name, phone and
--                     message history are removed from that event; amounts stay (anonymous) so the totals hold.
--   Export            no server code: the app reads what the person may already read (RLS) and builds the files.
--   Retention         error reports older than 12 months are deleted by the same daily job.

-- ---------------------------------------------------------------- "you typed a code just now"

/**
 * True when this session was signed in (or re-confirmed) with a one-time code in the last max_age seconds.
 * Supabase writes each sign-in method and its time into the token's amr claim, e.g. [{"method":"otp","timestamp":...}].
 */
create or replace function private.fresh_code(max_age integer default 600) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end
    ) a
    where a ->> 'method' in ('otp', 'sms', 'magiclink', 'email')
      and (a ->> 'timestamp') ~ '^\d+$'
      and (a ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - max_age
  );
$$;

-- ---------------------------------------------------------------- account deletion

create table public.account_deletions (
  user_id uuid primary key,
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null default now() + interval '30 days',
  reason text not null default ''
);

alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from anon, authenticated;
grant select on public.account_deletions to authenticated;
create policy account_deletions_read on public.account_deletions for select to authenticated
  using (user_id = auth.uid() or private.can_read_all());

/** Close my account now and erase it in 30 days. Returns when it will be erased. */
create or replace function public.request_account_deletion(p_reason text default '') returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  due timestamptz;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if private.is_owner(me) then
    raise exception 'The platform owner accounts cannot be deleted from the app' using errcode = '42501';
  end if;
  if not private.fresh_code() then
    raise exception 'code_required: confirm with a new 6-digit code first' using errcode = '42501';
  end if;
  insert into public.account_deletions as d (user_id, reason)
  values (me, left(coalesce(p_reason, ''), 500))
  on conflict (user_id) do update
    set requested_at = now(), purge_after = now() + interval '30 days', reason = excluded.reason
  returning d.purge_after into due;
  insert into public.audit (id, event_id, actor_id, action, target)
  values (replace(gen_random_uuid()::text, '-', ''), '_platform', me, 'account_deletion_requested', me::text);
  return due;
end $$;

/** Changed my mind: keep the account. Returns false when nothing was scheduled. */
create or replace function public.cancel_account_deletion() returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  delete from public.account_deletions where user_id = me;
  if not found then return false; end if;
  insert into public.audit (id, event_id, actor_id, action, target)
  values (replace(gen_random_uuid()::text, '-', ''), '_platform', me, 'account_deletion_cancelled', me::text);
  return true;
end $$;

-- ---------------------------------------------------------------- event deletion

/** Removes an event and everything in it (rows with a foreign key go by cascade; audit and errors have none). */
create or replace function private.drop_event(p_event_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.audit where event_id = p_event_id;
  update public.app_errors set event_id = null where event_id = p_event_id;
  delete from public.events where id = p_event_id;
end $$;

/** The owner deletes an event for good. Needs a code typed in the last 10 minutes. Returns the event's name. */
create or replace function public.delete_event(p_event_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  ev record;
begin
  select id, name, owner_id into ev from public.events where id = p_event_id;
  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  if me is null or (ev.owner_id <> me and not private.is_super_admin()) then
    raise exception 'Only the event owner can delete an event' using errcode = '42501';
  end if;
  if not private.fresh_code() then
    raise exception 'code_required: confirm with a new 6-digit code first' using errcode = '42501';
  end if;
  perform private.drop_event(p_event_id);
  insert into public.audit (id, event_id, actor_id, action, target)
  values (replace(gen_random_uuid()::text, '-', ''), '_platform', me, 'event_deleted', p_event_id || ' ' || ev.name);
  return ev.name;
end $$;

-- ---------------------------------------------------------------- guest removal from the card link

/**
 * A guest asks to be forgotten from one event, from their private card page.
 * Name, phone and notes go; the contact is opted out of messages; their message history and the payer details
 * on their payments are cleared. Pledge and payment amounts stay so the committee's totals still add up.
 * Returns false when the code is unknown.
 */
create or replace function public.forget_guest(card_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select id, event_id, contact_id into c from public.cards where code = card_code;
  if not found then return false; end if;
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

-- ---------------------------------------------------------------- the daily job

/** Erases accounts whose 30 days are up, and error reports older than 12 months. Returns accounts erased. */
create or replace function private.purge_deleted_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  d record;
  e record;
  n integer := 0;
begin
  for d in select user_id from public.account_deletions where purge_after <= now() for update skip locked loop
    -- Events they own go for everyone; events they only helped with lose them from the committee.
    for e in select id from public.events where owner_id = d.user_id loop
      perform private.drop_event(e.id);
    end loop;
    update public.events set member_ids = array_remove(member_ids, d.user_id) where d.user_id = any (member_ids);
    delete from public.members where user_id = d.user_id;
    update public.app_errors set user_id = null, name = null, email = null, phone = null where user_id = d.user_id;
    delete from public.platform_roles where user_id = d.user_id;
    delete from public.admin_secrets where user_id = d.user_id;
    delete from auth.users where id = d.user_id;
    delete from public.account_deletions where user_id = d.user_id;
    insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), '_platform', null, 'account_erased', d.user_id::text);
    n := n + 1;
  end loop;
  delete from public.app_errors where last_at < now() - interval '12 months';
  return n;
end $$;

revoke all on function public.request_account_deletion(text), public.cancel_account_deletion(),
  public.delete_event(text), public.forget_guest(text) from public;
grant execute on function public.request_account_deletion(text), public.cancel_account_deletion(),
  public.delete_event(text) to authenticated;
grant execute on function public.forget_guest(text) to anon, authenticated;
revoke all on function private.drop_event(text), private.purge_deleted_accounts() from public, anon, authenticated;
grant execute on function private.fresh_code(integer) to authenticated;

-- Every day at 02:30 Tanzania time (23:30 UTC).
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron not available: account purge schedule not created';
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.unschedule('purge-accounts') where exists (select 1 from cron.job where jobname = 'purge-accounts');
  perform cron.schedule('purge-accounts', '30 23 * * *', 'select private.purge_deleted_accounts()');
end $outer$;
