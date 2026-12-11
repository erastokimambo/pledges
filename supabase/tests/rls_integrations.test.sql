-- Integration keys and 2FA secrets are reachable only by the service role. Runs after rls.test.sql (uses its helpers).
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;
\set boss '''e1000000-0000-0000-0000-00000000000e'''
\set eve  '''e2000000-0000-0000-0000-00000000000e'''

insert into auth.users (id, email, email_confirmed_at) values
  (:boss, 'mifumoupdates@gmail.com', now()),
  (:eve, 'eve@example.com', now());

-- 2FA setup from the SQL editor (postgres role)
do $$
declare link text; s text;
begin
  link := private.setup_2fa('MifumoUpdates@gmail.com');
  s := (select totp_secret from public.admin_secrets where user_id = 'e1000000-0000-0000-0000-00000000000e');
  if link <> format('otpauth://totp/Pledges:mifumoupdates@gmail.com?secret=%s&issuer=Pledges', s) then raise exception 'FAIL: link %', link; end if;
  if s !~ '^[A-Z2-7]{32}$' then raise exception 'FAIL: secret is not 32 base32 chars: %', s; end if;
  begin
    perform private.setup_2fa('eve@example.com');
    raise exception 'FAIL: non-admin got 2FA';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;


set role authenticated;
select tests.login(:boss);
select tests.refused($q$select count(*) from integrations$q$, 'signed-in users cannot read integration keys');
select tests.refused($q$select count(*) from admin_secrets$q$, 'signed-in users cannot read 2FA secrets');
select tests.refused($q$insert into integrations (provider) values ('sms')$q$, 'signed-in users cannot write keys');
select tests.refused($q$select private.setup_2fa('mifumoupdates@gmail.com')$q$, 'setup_2fa is not callable through the API');
reset role;
set role anon;
select tests.login(null);
select tests.refused($q$select count(*) from integrations$q$, 'guests cannot read integration keys');
reset role;
set role service_role;
select tests.ok($q$insert into integrations (provider, fields) values ('sms', '{"apiKey": {"iv": "a", "tag": "b", "data": "c", "last4": "1234"}}')$q$, 'service role saves keys');
select tests.is($q$select count(*) from admin_secrets$q$, 1, 'service role reads 2FA secrets');
reset role;
\echo 'integrations.test.sql: all checks passed'
