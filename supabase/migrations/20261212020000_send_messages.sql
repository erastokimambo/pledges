-- Bulk message sending: queue with prepaid credits, and the functions the send-messages Edge Function uses.
--
-- Credits are spent on the server, in the same transaction that queues the messages, so a committee can
-- never queue more than it has paid for. One credit = one SMS part (160 plain / 70 Unicode characters,
-- 153 / 67 per part when split) or one WhatsApp message. A message that fails gives its credits back.
--
-- Flow:  web -> queue_messages()            (committee, checks access)
--        SQL jobs -> private.enqueue_messages() (cron/service, no access check, e.g. automatic thank-yous)
--        pg_cron (every minute) -> pg_net -> Edge Function send-messages
--             -> claim_messages() -> provider -> finish_message()

alter table public.messages
  add column credits integer not null default 1 check (credits >= 0),
  add column attempts integer not null default 0,
  add column provider_ref text,
  add column dedupe_key text,
  add column claimed_at timestamptz;

-- The same message (e.g. one automatic thank-you per contact) is queued at most once per event.
create unique index messages_dedupe_idx on public.messages (event_id, dedupe_key) where dedupe_key is not null;

-- ---------------------------------------------------------------- credits

/** Credits one message costs. SMS counts parts like the phone network does; WhatsApp is one per message. */
create or replace function private.message_credits(p_channel text, p_body text) returns integer
language plpgsql immutable set search_path = '' as $$
declare
  -- GSM 03.38 basic set; the extension characters count twice.
  gsm constant text := E'@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&''()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
  ext constant text := E'^{}\\[~]|€\f';
  units integer := 0;
  ch text;
  unicode boolean := false;
begin
  if p_channel = 'whatsapp' then return 1; end if;
  if p_body is null or p_body = '' then return 1; end if;
  foreach ch in array regexp_split_to_array(p_body, '') loop
    if strpos(gsm, ch) > 0 then units := units + 1;
    elsif strpos(ext, ch) > 0 then units := units + 2;
    else unicode := true; exit;
    end if;
  end loop;
  if unicode then
    -- UTF-16 units, as phones count them: characters beyond U+FFFF (most emoji) are 2.
    units := char_length(p_body) + char_length(regexp_replace(p_body, '[\u0001-\uffff]', '', 'g'));
    return case when units <= 70 then 1 else ceil(units / 67.0)::integer end;
  end if;
  return case when units <= 160 then 1 else ceil(units / 153.0)::integer end;
end $$;

/**
 * Queues messages for one event and spends its credits, all or nothing. No access check: callers are
 * public.queue_messages (which checks the committee) and server-side jobs. Items whose dedupe_key was
 * already queued for this event are skipped and cost nothing.
 *   p_items: [{ "contact_id": text, "body": text, "id"?: text, "dedupe_key"?: text }]
 * Returns the credits spent. Raises 'insufficient_credits' (P0001) when the event cannot afford them.
 */
create or replace function private.enqueue_messages(p_event_id text, p_channel text, p_kind text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  have integer;
  need integer;
begin
  if p_channel not in ('sms', 'whatsapp') then
    raise exception 'unknown channel %', p_channel using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'items must be a JSON array' using errcode = '22023';
  end if;

  select case when p_channel = 'sms' then sms_credits else whatsapp_credits end into have
    from public.events where id = p_event_id for update;
  if not found then
    raise exception 'event % not found', p_event_id using errcode = 'P0002';
  end if;

  create temp table if not exists pg_temp.enqueue_batch (
    id text, contact_id text, body text, dedupe_key text, credits integer
  ) on commit drop;
  truncate pg_temp.enqueue_batch;

  insert into pg_temp.enqueue_batch
  select distinct on (coalesce(i.dedupe_key, i.id))
    i.id, i.contact_id, i.body, i.dedupe_key, private.message_credits(p_channel, i.body)
  from (
    select coalesce(nullif(x ->> 'id', ''), replace(gen_random_uuid()::text, '-', '')) as id,
           x ->> 'contact_id' as contact_id, x ->> 'body' as body, nullif(x ->> 'dedupe_key', '') as dedupe_key
    from jsonb_array_elements(p_items) x
  ) i
  where not exists (
    select 1 from public.messages m where m.event_id = p_event_id and m.dedupe_key = i.dedupe_key
  );

  if exists (select 1 from pg_temp.enqueue_batch where contact_id is null or coalesce(body, '') = '') then
    raise exception 'every message needs contact_id and body' using errcode = '22023';
  end if;

  select coalesce(sum(credits), 0) into need from pg_temp.enqueue_batch;
  if need = 0 then return 0; end if;
  if need > have then
    raise exception 'insufficient_credits' using errcode = 'P0001',
      detail = format('%s %s credits needed, %s left', need, p_channel, have);
  end if;

  if p_channel = 'sms' then
    update public.events set sms_credits = sms_credits - need where id = p_event_id;
  else
    update public.events set whatsapp_credits = whatsapp_credits - need where id = p_event_id;
  end if;

  insert into public.messages (id, event_id, contact_id, channel, kind, body, status, credits, dedupe_key)
  select left(id, 40), p_event_id, contact_id, p_channel, coalesce(nullif(p_kind, ''), 'other'), body, 'queued', credits, dedupe_key
  from pg_temp.enqueue_batch;

  return need;
end $$;

/** Committee (or super admin) queues messages for an open event. Returns the credits spent. */
create or replace function public.queue_messages(p_event_id text, p_channel text, p_kind text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare spent integer;
begin
  if not (private.is_super_admin() or (private.is_member(p_event_id) and private.event_open(p_event_id))) then
    raise exception 'Only the committee of an open event can send messages' using errcode = '42501';
  end if;
  spent := private.enqueue_messages(p_event_id, p_channel, p_kind, p_items);
  if spent > 0 then
    insert into public.audit (id, event_id, actor_id, action, target)
    values (replace(gen_random_uuid()::text, '-', ''), p_event_id, auth.uid(), 'queue_messages',
            format('%s %s %s (%s credits)', jsonb_array_length(p_items), p_channel, p_kind, spent));
  end if;
  return spent;
end $$;

-- Messages are only added through queue_messages, so credits are always paid.
drop policy messages_create on public.messages;
revoke insert on public.messages from authenticated;

-- ---------------------------------------------------------------- send job (service role only)

/**
 * Claims up to p_limit queued messages on the given channels (queued -> sending) for one run of the
 * send job. SKIP LOCKED means two overlapping runs never get the same message. Messages left in
 * 'sending' for 15 minutes (a run that crashed) are failed and refunded first.
 */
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
  select c.id, c.event_id, e.name, c.channel, c.kind, c.body, k.phone, coalesce(k.opted_out, false), c.credits
  from claimed c
  join public.events e on e.id = c.event_id
  left join public.contacts k on k.id = c.contact_id
  order by c.created_at, c.id;
end $$;

/** Records how sending went. A failed message gives its credits back to its event. */
create or replace function public.finish_message(p_id text, p_ok boolean, p_error text default null, p_provider_ref text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  update public.messages set
    status = case when p_ok then 'sent' else 'failed' end,
    sent_at = case when p_ok then now() else null end,
    error = case when p_ok then null else left(coalesce(p_error, 'failed'), 500) end,
    provider_ref = p_provider_ref
  where id = p_id and status = 'sending'
  returning event_id, channel, credits into m;
  if not found or p_ok then return; end if;
  if m.channel = 'sms' then
    update public.events set sms_credits = sms_credits + m.credits where id = m.event_id;
  else
    update public.events set whatsapp_credits = whatsapp_credits + m.credits where id = m.event_id;
  end if;
end $$;

revoke all on function private.message_credits(text, text), private.enqueue_messages(text, text, text, jsonb),
  public.queue_messages(text, text, text, jsonb), public.claim_messages(text[], integer),
  public.finish_message(text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.queue_messages(text, text, text, jsonb) to authenticated;
grant execute on function private.message_credits(text, text) to anon, authenticated;
grant execute on function public.claim_messages(text[], integer), public.finish_message(text, boolean, text, text),
  private.enqueue_messages(text, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------- schedule

-- Every minute, pg_cron asks the send-messages Edge Function to send what is queued. The function's URL
-- and its secret are read from Supabase Vault at run time (see supabase/README.md, "Turn on sending"),
-- so nothing secret is in this file and the job does nothing until they are set.
-- Skipped where pg_cron / pg_net are not installed (plain Postgres in CI).
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron or pg_net not available: send-messages schedule not created';
    return;
  end if;
  create extension if not exists pg_cron;
  create extension if not exists pg_net;

  create or replace function private.kick_send_messages() returns void
  language plpgsql security definer set search_path = '' as $f$
  declare url text; secret text;
  begin
    if not exists (select 1 from public.messages where status = 'queued') then return; end if;
    select decrypted_secret into url from vault.decrypted_secrets where name = 'send_messages_url';
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'send_messages_secret';
    if url is null or secret is null then return; end if;
    perform net.http_post(
      url := url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-job-secret', secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  end $f$;
  revoke all on function private.kick_send_messages() from public, anon, authenticated;

  perform cron.unschedule('send-messages') where exists (select 1 from cron.job where jobname = 'send-messages');
  perform cron.schedule('send-messages', '* * * * *', 'select private.kick_send_messages()');
end $outer$;
