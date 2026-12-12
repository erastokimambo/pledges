-- Error tracking, the way The Table does it (Era, 12 Dec 2026: "see the table how they handle error and implement here").
--
-- No outside service. The app reports the errors people actually see, into one list on Super admin → Errors:
--   web / Android app -> public.report_error()      (anyone, signed in or not: people who can't sign in are the point)
--   Edge Functions    -> insert as service_role      (a server failure, with the reason and the support reference)
-- Each row says what broke, what the person was doing, who it was (when known), the page, the device and the
-- support reference they were shown, so a call to support with "my code is K7Q2MX" finds the exact failure.
-- The same error from the same person within 30 minutes is counted on one row instead of filling the list.
--
-- Alerts: the send-messages job (every minute) asks private.claim_error_alert() whether to text the admin. At most
-- one text every 30 minutes (it counts the rest), none from 22:00 to 07:00 Tanzania time (one text at 07:00 instead).

create table public.app_errors (
  id bigint generated always as identity primary key,
  -- crash: the page broke · failed: a save or load failed with no plain answer · signin: a sign-in step failed
  -- server: an Edge Function failed · answer: the person was shown the server's own sentence (not alerted)
  kind text not null default 'failed' check (kind in ('crash', 'failed', 'signin', 'server', 'answer')),
  source text not null default 'web' check (source in ('web', 'android', 'server')),
  message text not null,
  action text not null default '',
  page text not null default '',
  status integer,
  ref text,                         -- the support reference the person was shown
  raw text,                         -- the underlying reason (never shown to the person)
  user_id uuid,
  name text,
  email text,
  phone text,
  event_id text,
  device text not null default '',
  visitor text,                     -- a random id per browser, so repeats from one person fold together
  fingerprint text not null,
  count integer not null default 1,
  alert boolean not null default false,
  alerted_at timestamptz,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  handled_at timestamptz,
  note text not null default ''
);
create index app_errors_open_idx on public.app_errors (last_at desc) where handled_at is null;
create index app_errors_fingerprint_idx on public.app_errors (fingerprint, last_at desc);
create index app_errors_ref_idx on public.app_errors (ref) where ref is not null;
create index app_errors_alert_idx on public.app_errors (created_at) where alert and alerted_at is null;

alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;
-- Super admins read, mark handled (with a note) and delete. Nobody inserts directly: report_error() does.
grant select, update, delete on public.app_errors to authenticated;
create policy app_errors_read on public.app_errors for select to authenticated using (private.is_super_admin());
create policy app_errors_update on public.app_errors for update to authenticated
  using (private.is_super_admin()) with check (private.is_super_admin());
create policy app_errors_delete on public.app_errors for delete to authenticated using (private.is_super_admin());

-- Only "handled" and the note change from the page; everything else stays as reported.
create or replace function private.app_errors_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if (new.kind, new.source, new.message, new.action, new.page, new.status, new.ref, new.raw, new.user_id, new.name,
        new.email, new.phone, new.event_id, new.device, new.visitor, new.fingerprint, new.count, new.alert,
        new.alerted_at, new.created_at, new.last_at)
       is distinct from
       (old.kind, old.source, old.message, old.action, old.page, old.status, old.ref, old.raw, old.user_id, old.name,
        old.email, old.phone, old.event_id, old.device, old.visitor, old.fingerprint, old.count, old.alert,
        old.alerted_at, old.created_at, old.last_at) then
      raise exception 'Only handled and note can be changed' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger app_errors_guard before update on public.app_errors for each row execute function private.app_errors_guard();

-- Who gets the alert texts. One row; super admins only (the phone number is not public).
create table public.error_alerts (
  id boolean primary key default true check (id),
  text_admin boolean not null default true,
  phone text not null default '',
  last_text_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.error_alerts (id) values (true);
alter table public.error_alerts enable row level security;
revoke all on public.error_alerts from anon, authenticated;
grant select, update on public.error_alerts to authenticated;
create policy error_alerts_read on public.error_alerts for select to authenticated using (private.is_super_admin());
create policy error_alerts_update on public.error_alerts for update to authenticated
  using (private.is_super_admin()) with check (private.is_super_admin());

-- ---------------------------------------------------------------- recording

/** Control characters out, trimmed, at most n characters. */
create or replace function private.err_clean(s text, n integer) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(s, ''), '[\x01-\x1f\x7f]+', ' ', 'g')), n)
$$;

/**
 * Left out of the list (The Table, 16 Nov: "the list should show only real problems"):
 * expected prompts the person can act on, and noise from the visitor's own browser (extensions, translators,
 * in-app browsers). The web app keeps the same lists (web/src/domain/errorReport.ts) so it doesn't send them.
 */
create or replace function private.err_ignored(msg text, act text) returns boolean
language sql immutable set search_path = '' as $$
  select msg ~* '^(Enter the 6-digit code|That code isn.t right|Please wait \d+ seconds?)'
      or (coalesce(msg, '') || ' ' || coalesce(act, '')) ~* '(ethereum|web3|solana|phantom|metamask|tronweb|__gCrWeb|__firefox__|webkit\.messageHandlers|chrome-extension:|moz-extension:|safari-(web-)?extension:|_META\.IAB|IABInnerFrame|FBNav|ResizeObserver loop)'
      or msg ~* '^(The page broke: |Something didn.t finish: )?(Translation Error|Script error\.?)$'
$$;

/**
 * The app reports an error it showed. Open to everyone. Returns the row id, or null when it was left out
 * (empty, expected, noise, or more than 40 reports from one person in 10 minutes).
 *   p: { kind, source, message, action, page, status, ref, eventId, device, visitor, name, email, phone }
 * Signed-in people are known from their session; what they typed is only used when signed out.
 */
create or replace function public.report_error(p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  u record;
  k text := coalesce(nullif(p ->> 'kind', ''), 'failed');
  src text := coalesce(nullif(p ->> 'source', ''), 'web');
  msg text := private.err_clean(p ->> 'message', 300);
  act text := private.err_clean(p ->> 'action', 160);
  pg text := private.err_clean(p ->> 'page', 160);
  rf text := upper(private.err_clean(p ->> 'ref', 12));
  vis text := private.err_clean(p ->> 'visitor', 40);
  st integer;
  nm text; em text; ph text; ev text;
  who text;
  fp text;
  same bigint;
  recent integer;
  serious boolean;
  hdr jsonb;
  ip text;
  n integer;
begin
  if msg = '' then return null; end if;
  if private.err_ignored(msg, act) then return null; end if;
  if k not in ('crash', 'failed', 'signin', 'answer') then k := 'failed'; end if;   -- 'server' only from the functions
  if src not in ('web', 'android') then src := 'web'; end if;
  if rf !~ '^[A-Z0-9]{4,12}$' then rf := null; end if;
  begin st := nullif(p ->> 'status', '')::integer; exception when others then st := null; end;

  if uid is not null then
    select au.email, au.phone, coalesce(au.raw_user_meta_data ->> 'name', au.raw_user_meta_data ->> 'full_name') as name
      into u from auth.users au where au.id = uid;
    em := lower(nullif(u.email, '')); ph := nullif(u.phone, ''); nm := nullif(private.err_clean(u.name, 80), '');
  end if;
  nm := coalesce(nm, nullif(private.err_clean(p ->> 'name', 80), ''));
  em := coalesce(em, nullif(lower(private.err_clean(p ->> 'email', 120)), ''));
  if em is not null and em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then em := null; end if;
  ph := coalesce(ph, nullif(private.err_clean(p ->> 'phone', 30), ''));
  ev := nullif(private.err_clean(p ->> 'eventId', 60), '');
  if ev is not null and not exists (select 1 from public.events e where e.id = ev) then ev := null; end if;

  -- Per person: 40 reports in 10 minutes, so a broken page (or a script) can't flood the list.
  begin hdr := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then hdr := null; end;
  ip := split_part(coalesce(hdr ->> 'cf-connecting-ip', hdr ->> 'x-forwarded-for', ''), ',', 1);
  who := coalesce(uid::text, nullif(vis, ''), em, ph, nullif(btrim(ip), ''), 'anon');
  select coalesce(sum(e.count), 0) into recent from public.app_errors e
    where e.last_at > now() - interval '10 minutes'
      and coalesce(e.user_id::text, e.visitor, e.email, e.phone, 'anon') = who;
  if recent >= 40 then return null; end if;

  -- Worth a text to the admin: the page broke, a failure with no plain answer, a sign-in that failed.
  -- Never a super admin's own slips.
  serious := k in ('crash', 'failed', 'signin') and not private.is_super_admin();

  fp := left(concat_ws('|', k, msg, act, who), 600);
  select e.id into same from public.app_errors e
    where e.fingerprint = fp and e.handled_at is null and e.last_at > now() - interval '30 minutes'
    order by e.id desc limit 1;
  if same is not null then
    update public.app_errors set count = count + 1, last_at = now(), ref = coalesce(rf, ref),
      name = coalesce(name, nm), email = coalesce(email, em), phone = coalesce(phone, ph), event_id = coalesce(event_id, ev)
      where id = same;
    return same;
  end if;

  insert into public.app_errors (kind, source, message, action, page, status, ref, user_id, name, email, phone, event_id,
                                 device, visitor, fingerprint, alert)
  values (k, src, msg, act, pg, st, rf, uid, nm, em, ph, ev, private.err_clean(p ->> 'device', 60), nullif(vis, ''), fp, serious)
  returning id into same;

  -- Keep the newest 2000; the oldest handled ones go first.
  select count(*) into n from public.app_errors;
  if n > 2000 then
    delete from public.app_errors where id in (
      select id from public.app_errors order by handled_at is null, id limit n - 2000);
  end if;
  return same;
end $$;

revoke all on function public.report_error(jsonb) from public;
grant execute on function public.report_error(jsonb) to anon, authenticated, service_role;
revoke all on function private.err_clean(text, integer), private.err_ignored(text, text), private.app_errors_guard() from public, anon, authenticated;
grant execute on function private.err_clean(text, integer), private.err_ignored(text, text) to service_role;

/**
 * An Edge Function failed (service role only). Same folding as report_error; always alerted.
 * Returns the row id.
 */
create or replace function private.record_server_error(p_message text, p_action text, p_ref text, p_raw text, p_user_id uuid default null)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  msg text := private.err_clean(p_message, 300);
  act text := private.err_clean(p_action, 160);
  fp text := left(concat_ws('|', 'server', msg, act, coalesce(p_user_id::text, 'anon')), 600);
  same bigint;
begin
  if msg = '' then msg := 'Server error'; end if;
  select e.id into same from public.app_errors e
    where e.fingerprint = fp and e.handled_at is null and e.last_at > now() - interval '30 minutes'
    order by e.id desc limit 1;
  if same is not null then
    update public.app_errors set count = count + 1, last_at = now(), ref = coalesce(nullif(p_ref, ''), ref),
      raw = coalesce(nullif(private.err_clean(p_raw, 500), ''), raw) where id = same;
    return same;
  end if;
  insert into public.app_errors (kind, source, message, action, status, ref, raw, user_id, email, phone, fingerprint, alert)
  select 'server', 'server', msg, act, 500, nullif(p_ref, ''), nullif(private.err_clean(p_raw, 500), ''), p_user_id,
         lower(nullif(au.email, '')), nullif(au.phone, ''), fp, true
    from (select 1) x left join auth.users au on au.id = p_user_id
  returning id into same;
  return same;
end $$;
revoke all on function private.record_server_error(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function private.record_server_error(text, text, text, text, uuid) to service_role;

-- PostgREST only exposes public functions: a thin wrapper the Edge Functions call with the service key.
create or replace function public.record_server_error(p_message text, p_action text, p_ref text, p_raw text, p_user_id uuid default null)
returns bigint
language sql security definer set search_path = '' as $$
  select private.record_server_error(p_message, p_action, p_ref, p_raw, p_user_id)
$$;
revoke all on function public.record_server_error(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.record_server_error(text, text, text, text, uuid) to service_role;

-- ---------------------------------------------------------------- alert texts

/** Kind of error, as the admin reads it in a text. */
create or replace function private.err_kind_label(k text) returns text
language sql immutable set search_path = '' as $$
  select case k when 'crash' then 'Page broke' when 'signin' then 'Sign-in' when 'server' then 'Server'
                when 'answer' then 'Refused' else 'Failed' end
$$;

/**
 * Whether to text the admin now, and what. Returns no row when not. Marks the errors it covers as alerted.
 * At most one text per 30 minutes; quiet 22:00–07:00 Tanzania time (UTC+3), so what came in overnight goes at 07:00.
 */
create or replace function public.claim_error_alert(p_now timestamptz default now())
returns table (phone text, body text)
language plpgsql security definer set search_path = '' as $$
declare
  s public.error_alerts;
  h integer := extract(hour from (p_now at time zone 'UTC') + interval '3 hours')::integer;
  total integer;
  latest public.app_errors;
  since timestamptz;
begin
  select * into s from public.error_alerts where id for update;
  if not found or not s.text_admin or btrim(s.phone) = '' then return; end if;
  if h >= 22 or h < 7 then return; end if;
  if s.last_text_at is not null and s.last_text_at > p_now - interval '30 minutes' then return; end if;

  select count(*), min(created_at) into total, since from public.app_errors
    where alert and alerted_at is null and handled_at is null;
  if total = 0 then return; end if;
  select * into latest from public.app_errors
    where alert and alerted_at is null and handled_at is null order by created_at desc limit 1;

  update public.app_errors set alerted_at = p_now where alert and alerted_at is null;
  update public.error_alerts set last_text_at = p_now where id;

  phone := s.phone;
  body := left(
    case when total = 1 then 'Pledges error: ' else format('Pledges: %s new errors. Latest: ', total) end
    || private.err_kind_label(latest.kind) || ' - ' || left(latest.message, 90)
    || coalesce(' (' || nullif(coalesce(latest.name, latest.phone, latest.email, ''), '') || ')', '')
    || coalesce(' ref ' || latest.ref, '')
    || '. Super admin > Errors.', 300);
  return next;
end $$;
revoke all on function public.claim_error_alert(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_error_alert(timestamptz) to service_role;
revoke all on function private.err_kind_label(text) from public, anon, authenticated;
grant execute on function private.err_kind_label(text) to service_role;
