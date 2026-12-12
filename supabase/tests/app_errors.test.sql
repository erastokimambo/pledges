-- Error tracking: reporting, folding repeats, filters, access, and the admin alert text.
-- Runs after rls.test.sql (same database, its tests.* helpers and users).

reset role;
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;
\set admin  '''e0000000-0000-0000-0000-00000000000e'''
\set guest  '''a1000000-0000-0000-0000-0000000000a1'''
update auth.users set email_confirmed_at = now() where id = :admin;   -- rls.test.sql ends with it unconfirmed
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  values (:guest, 'Guest1@Example.com', now(), '{"name": "Neema Guest"}');

-- ======================================================== reporting (anyone)
set role anon;
select tests.login(null);
select tests.ok($q$select public.report_error('{"kind":"failed","message":"Could not save the pledge","action":"Save pledge","page":"/pledges","ref":"k7q2mx","visitor":"v1","phone":"0712000999"}')$q$, 'signed out person can report');
select tests.refused($q$select count(*) from app_errors$q$, 'signed out cannot read the list');
select tests.refused($q$insert into app_errors (message, fingerprint) values ('x', 'x')$q$, 'nobody inserts directly');
select tests.is($q$select count(*) from (select public.report_error('{"message":""}') r) x where r is null$q$, 1, 'empty message left out');
select tests.is($q$select count(*) from (select public.report_error('{"message":"Enter the 6-digit code"}') r) x where r is null$q$, 1, 'expected prompt left out');
select tests.is($q$select count(*) from (select public.report_error('{"message":"The page broke: window.ethereum is undefined"}') r) x where r is null$q$, 1, 'extension noise left out');
-- the same error again folds onto the first row
select tests.ok($q$select public.report_error('{"kind":"failed","message":"Could not save the pledge","action":"Save pledge","visitor":"v1"}')$q$, 'repeat reported');
select tests.ok($q$select public.report_error('{"kind":"server","message":"Pretending to be the server","visitor":"v1"}')$q$, 'kind server from the app is downgraded');

set role authenticated;
select tests.login(:guest);
select tests.ok($q$select public.report_error('{"kind":"crash","message":"The page broke: x is not a function","page":"/budget","name":"Someone Else"}')$q$, 'signed-in person reports');
select tests.is($q$select count(*) from app_errors$q$, 0, 'a normal user cannot read the list');

-- ======================================================== what was stored (super admin)
select tests.login(:admin);
select tests.is($q$select count(*) from app_errors$q$, 3, 'three rows');
select tests.is($q$select count from app_errors where message = 'Could not save the pledge'$q$, 2, 'repeat counted on one row');
select tests.is($q$select count(*) from app_errors where message = 'Could not save the pledge' and ref = 'K7Q2MX' and phone = '0712000999' and alert$q$, 1, 'ref upper-cased, typed phone kept, alerted');
select tests.is($q$select count(*) from app_errors where message = 'Pretending to be the server' and kind = 'failed'$q$, 1, 'server kind refused from the app');
select tests.is($q$select count(*) from app_errors where kind = 'crash' and name = 'Neema Guest' and email = 'guest1@example.com' and user_id is not null$q$, 1, 'signed-in person known from the session, not what was typed');
select tests.ok($q$update app_errors set handled_at = now(), note = 'Called her' where kind = 'crash'$q$, 'admin marks handled with a note');
select tests.refused($q$update app_errors set message = 'changed' where kind = 'crash'$q$, 'admin cannot rewrite what was reported');
select tests.ok($q$update error_alerts set phone = '+255712000111', text_admin = true$q$, 'admin sets the alert phone');
select tests.ok($q$select public.report_error('{"kind":"failed","message":"My own slip"}')$q$, 'admin reports');
select tests.is($q$select count(*) from app_errors where message = 'My own slip' and not alert$q$, 1, 'super admin slips are not texted');
select tests.refused($q$select * from public.claim_error_alert()$q$, 'only the job claims alerts');

set role authenticated;
select tests.login(:guest);
select tests.ok($q$update error_alerts set phone = '+255700000000'$q$, 'normal user update touches nothing');
select tests.is($q$select count(*) from error_alerts$q$, 0, 'normal user cannot read the alert phone');
reset role;
select tests.is($q$select count(*) from error_alerts where phone = '+255712000111'$q$, 1, 'normal user did not change the alert phone');

-- rate limit: 40 reports from one person in 10 minutes
set role anon;
select tests.login(null);
do $$ begin for i in 1..45 loop perform public.report_error(jsonb_build_object('message', 'flood ' || i, 'visitor', 'flooder')); end loop; end $$;
reset role;
select tests.is($q$select count(*) from app_errors where visitor = 'flooder'$q$, 40, 'one person capped at 40 in 10 minutes');
delete from app_errors where visitor = 'flooder';

-- ======================================================== server failures and alerts (service role)
set role service_role;
select tests.ok($q$select public.record_server_error('Server error', 'POST /admin/integrations/sms/test', 'AB12CD', 'TypeError: boom', null)$q$, 'function records a failure');
select tests.is($q$select count(*) from app_errors where kind = 'server' and source = 'server' and raw = 'TypeError: boom' and alert$q$, 1, 'server failure stored with its reason');
-- 23:30 in Dar (20:30 UTC): quiet
select tests.is($q$select count(*) from public.claim_error_alert('2026-12-12 20:30:00+00')$q$, 0, 'no text at night');
-- 09:00 in Dar (06:00 UTC): one text for everything open
select tests.is($q$select count(*) from public.claim_error_alert('2026-12-12 06:00:00+00') where phone = '+255712000111' and body like 'Pledges: 3 new errors%'$q$, 1, 'one text counting the open errors');
select tests.is($q$select count(*) from app_errors where alert and alerted_at is null$q$, 0, 'covered errors marked texted');
select tests.ok($q$select public.record_server_error('Server error', 'GET /x', 'ZZ99ZZ', 'again', null)$q$, 'another failure');
select tests.is($q$select count(*) from public.claim_error_alert('2026-12-12 06:10:00+00')$q$, 0, 'at most one text every 30 minutes');
select tests.is($q$select count(*) from public.claim_error_alert('2026-12-12 06:31:00+00') where body like 'Pledges error: Server - Server error%ref ZZ99ZZ%'$q$, 1, 'next text after 30 minutes');
update error_alerts set text_admin = false;
select tests.ok($q$select public.record_server_error('Server error', 'GET /y', null, 'off', null)$q$, 'failure while texts off');
select tests.is($q$select count(*) from public.claim_error_alert('2026-12-12 09:00:00+00')$q$, 0, 'no text when switched off');

reset role;
update auth.users set email_confirmed_at = null where id = :admin;
delete from app_errors;
update error_alerts set text_admin = true, phone = '', last_text_at = null;

\echo 'app_errors.test.sql: all checks passed'
