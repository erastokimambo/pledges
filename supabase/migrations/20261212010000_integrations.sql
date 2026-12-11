-- Encrypted integration keys (Beem SMS, WhatsApp, payments) and super admin authenticator secrets.
-- Only the service role (Edge Functions) can touch these tables: RLS is on with no policies, and the
-- API roles have no grants. Keys are AES-256-GCM boxes made with MASTER_KEY (an Edge Function secret).

create table public.integrations (
  provider text primary key,
  fields jsonb not null default '{}'::jsonb,   -- field -> { iv, tag, data, last4 }
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table public.admin_secrets (
  user_id uuid primary key,
  totp_secret text not null,                    -- base32, for Google Authenticator / Authy
  created_at timestamptz not null default now()
);

alter table public.integrations enable row level security;
alter table public.admin_secrets enable row level security;
revoke all on public.integrations, public.admin_secrets from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.integrations, public.admin_secrets to service_role;
    grant insert on public.audit to service_role;
  end if;
end $$;

/**
 * One-time 2FA setup for a super admin. Run in the Supabase SQL editor:
 *   select private.setup_2fa('kimambo.erasto@gmail.com');
 * and scan (or paste) the returned otpauth:// link into Google Authenticator or Authy.
 * Running it again replaces the old secret. Not callable through the API.
 */
create or replace function private.setup_2fa(admin_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  raw bytea := extensions.gen_random_bytes(20);
  alphabet text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  bits text := '';
  secret text := '';
  i int;
begin
  select id into uid from auth.users where lower(email) = lower(admin_email) and email_confirmed_at is not null;
  if uid is null then raise exception 'No confirmed account with email %', admin_email; end if;
  if lower(admin_email) not in ('kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com') then
    raise exception '% is not a super admin (see private.is_super_admin)', admin_email;
  end if;
  for i in 0 .. length(raw) - 1 loop
    bits := bits || lpad((get_byte(raw, i)::bit(8))::text, 8, '0');
  end loop;
  i := 1;
  while i <= length(bits) loop
    secret := secret || substr(alphabet, ('b' || rpad(substr(bits, i, 5), 5, '0'))::bit(5)::int + 1, 1);
    i := i + 5;
  end loop;
  insert into public.admin_secrets (user_id, totp_secret) values (uid, secret)
    on conflict (user_id) do update set totp_secret = excluded.totp_secret, created_at = now();
  return format('otpauth://totp/Pledges:%s?secret=%s&issuer=Pledges', lower(admin_email), secret);
end $$;

revoke all on function private.setup_2fa(text) from public, anon, authenticated;
