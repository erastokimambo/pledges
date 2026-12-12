-- Data rights (PDPA): account deletion with a fresh code + 30-day grace, owner deletes an event,
-- guest removes their details from the card link, the daily purge. Runs after rls.test.sql.

reset role;
\set del   '''da000000-0000-0000-0000-0000000000d1'''
\set helper '''da000000-0000-0000-0000-0000000000d2'''
\set admin '''e0000000-0000-0000-0000-00000000000e'''
update auth.users set email_confirmed_at = now() where id = :admin;
insert into auth.users (id, email, phone, email_confirmed_at, phone_confirmed_at) values
  (:del,    null, '255700000099', null, now()),
  (:helper, 'helper@example.com', null, now(), null);
insert into public.events (id, name, owner_id, member_ids) values
  ('dr1', 'Harusi ya Kufuta', :del, array[:del, :helper]::uuid[]),
  ('dr2', 'Sendoff ya Helper', :helper, array[:helper, :del]::uuid[]);
update public.events set plan = 'event' where id = 'dr2';
insert into public.members (id, event_id, user_id, email, name, role) values
  ('dr2_del', 'dr2', :del, 'del@example.com', 'Del', 'member');
insert into public.contacts (id, event_id, name, phone, notes) values
  ('drc1', 'dr2', 'Mgeni Mmoja', '+255711111111', 'rafiki'),
  ('drc2', 'dr2', 'Mgeni Wawili', '+255722222222', null);
insert into public.pledges (id, event_id, contact_id, amount) values ('drp1', 'dr2', 'drc1', 50000);
insert into public.payments (id, event_id, contact_id, amount, payer_name, payer_phone, raw_text) values
  ('drpay1', 'dr2', 'drc1', 20000, 'MGENI MMOJA', '255711111111', 'Umepokea Tsh20,000 kutoka MGENI MMOJA');
insert into public.cards (id, code, event_id, contact_id, guest_name) values
  ('DRCARD01', 'DRCARD01', 'dr2', 'drc1', 'Mgeni Mmoja'),
  ('DRCARD02', 'DRCARD02', 'dr2', 'drc2', 'Mgeni Wawili');
insert into public.messages (id, event_id, contact_id, channel, body) values
  ('drm1', 'dr2', 'drc1', 'sms', 'Karibu Mgeni Mmoja'),
  ('drm2', 'dr2', 'drc2', 'sms', 'Karibu Mgeni Wawili');
insert into public.audit (id, event_id, actor_id, action) values ('dra1', 'dr1', :del, 'add_contact');
insert into public.app_errors (kind, message, user_id, name, phone, event_id, fingerprint) values
  ('failed', 'x', :del, 'Del', '255700000099', 'dr1', 'fp-dr'),
  ('failed', 'old', null, null, null, null, 'fp-old');
update public.app_errors set last_at = now() - interval '13 months' where fingerprint = 'fp-old';

-- Signs in with the given amr (how the session proved itself), like Supabase's token.
create function tests.login_amr(who uuid, method text, age_s integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', method, 'timestamp', extract(epoch from now())::bigint - age_s)))::text, false);
end $$;
grant execute on function tests.login_amr(uuid, text, integer) to authenticated;

set role authenticated;

-- ======================================================== account deletion
select tests.login_amr(:del, 'password', 5);
select tests.refused($q$select public.request_account_deletion('')$q$, 'a password session must confirm with a code first');
select tests.login_amr(:del, 'otp', 900);
select tests.refused($q$select public.request_account_deletion('')$q$, 'a code from 15 minutes ago is too old');
select tests.login_amr(:del, 'otp', 30);
select tests.ok($q$select public.request_account_deletion('moving on')$q$, 'a fresh code closes the account');
select tests.is($q$select count(*) from account_deletions$q$, 1, 'they see their own deletion');
select tests.is($q$select round(extract(epoch from purge_after - requested_at) / 86400) from account_deletions$q$, 30, 'erased after 30 days');
select tests.login(:helper);
select tests.is($q$select count(*) from account_deletions$q$, 0, 'others do not see it');
select tests.is($q$select public.cancel_account_deletion()::int$q$, 0, 'nothing to cancel for someone else');

select tests.login(:del);
select tests.is($q$select public.cancel_account_deletion()::int$q$, 1, 'signing in and cancelling keeps the account');
select tests.is($q$select count(*) from account_deletions$q$, 0, 'deletion cancelled');
select tests.login_amr(:del, 'otp', 30);
select tests.ok($q$select public.request_account_deletion('')$q$, 'asked again');

select tests.login_amr(:admin, 'otp', 30);
select tests.refused($q$select public.request_account_deletion('')$q$, 'owner accounts cannot be deleted from the app');
select tests.login(null);
select tests.refused($q$select public.request_account_deletion('')$q$, 'anonymous cannot ask');

-- ======================================================== guest removal from the card link
select tests.is($q$select public.forget_guest('NOPE')::int$q$, 0, 'unknown card code removes nothing');
select tests.is($q$select public.forget_guest('DRCARD01')::int$q$, 1, 'guest removes their details (no sign-in)');
reset role;
select tests.is($q$select count(*) from contacts where id = 'drc1' and name = 'Removed guest' and phone = '' and notes is null and opted_out$q$, 1, 'name, phone and notes gone, opted out');
select tests.is($q$select count(*) from cards where id = 'DRCARD01' and guest_name is null$q$, 1, 'card no longer names them');
select tests.is($q$select count(*) from messages where contact_id = 'drc1'$q$, 0, 'their messages are gone');
select tests.is($q$select count(*) from payments where id = 'drpay1' and payer_name is null and payer_phone is null and raw_text is null and amount = 20000$q$, 1, 'payment kept, payer details gone');
select tests.is($q$select amount from pledges where id = 'drp1'$q$, 50000, 'pledge amount kept for the totals');
select tests.is($q$select count(*) from contacts where id = 'drc2' and name = 'Mgeni Wawili'$q$, 1, 'other guests untouched');
select tests.is($q$select count(*) from messages where contact_id = 'drc2'$q$, 1, 'other guests keep their messages');

-- ======================================================== event deletion
insert into public.audit (id, event_id, actor_id, action) values ('dra2', 'dr2', 'da000000-0000-0000-0000-0000000000d2', 'add_contact');
set role authenticated;
select tests.login_amr(:del, 'otp', 30);
select tests.refused($q$select public.delete_event('dr2')$q$, 'a committee member cannot delete the event');
select tests.login(:helper);
select tests.refused($q$select public.delete_event('dr2')$q$, 'the owner needs a fresh code');
select tests.login_amr(:helper, 'otp', 60);
select tests.refused($q$select public.delete_event('nope')$q$, 'unknown event');
select tests.is($q$select count(*) from (select public.delete_event('dr2') = 'Sendoff ya Helper' as ok) x where ok$q$, 1, 'owner deletes their event');
reset role;
select tests.is($q$select count(*) from events where id = 'dr2'$q$, 0, 'event gone');
select tests.is($q$select count(*) from contacts where event_id = 'dr2'$q$, 0, 'its contacts gone');
select tests.is($q$select count(*) from cards where event_id = 'dr2'$q$, 0, 'its cards gone');
select tests.is($q$select count(*) from audit where event_id = 'dr2'$q$, 0, 'its audit rows gone');
select tests.is($q$select count(*) from audit where action = 'event_deleted' and target like 'dr2 %'$q$, 1, 'deletion recorded on the platform log');

-- ======================================================== the daily purge
select tests.is($q$select private.purge_deleted_accounts()$q$, 0, 'nothing due before 30 days');
select tests.is($q$select count(*) from app_errors where fingerprint = 'fp-old'$q$, 0, 'error reports older than 12 months deleted');
insert into public.events (id, name, owner_id, member_ids) values ('dr3', 'Kikao cha Helper', :helper, array[:helper, :del]::uuid[]);
insert into public.members (id, event_id, user_id, email, name, role) values ('dr3_del', 'dr3', :del, 'del@example.com', 'Del', 'member');
update public.account_deletions set purge_after = now() - interval '1 minute' where user_id = :del;
select tests.is($q$select private.purge_deleted_accounts()$q$, 1, 'due account erased');
select tests.is($q$select count(*) from auth.users where id = 'da000000-0000-0000-0000-0000000000d1'$q$, 0, 'sign-in account gone');
select tests.is($q$select count(*) from events where id = 'dr1'$q$, 0, 'events they owned gone');
select tests.is($q$select count(*) from audit where event_id = 'dr1'$q$, 0, 'audit of their events gone');
select tests.is($q$select count(*) from events where id = 'dr3' and not ('da000000-0000-0000-0000-0000000000d1' = any (member_ids))$q$, 1, 'removed from committees they helped on');
select tests.is($q$select count(*) from members where user_id = 'da000000-0000-0000-0000-0000000000d1'$q$, 0, 'committee rows gone');
select tests.is($q$select count(*) from app_errors where fingerprint = 'fp-dr' and user_id is null and name is null and phone is null and event_id is null$q$, 1, 'error reports kept without who');
select tests.is($q$select count(*) from account_deletions$q$, 0, 'deletion request cleared');
select tests.is($q$select count(*) from events where id = 'dr3'$q$, 1, 'other people''s events stay');

-- The browser cannot run the purge or drop an event directly.
set role authenticated;
select tests.login(:admin);
select tests.refused($q$select private.purge_deleted_accounts()$q$, 'no one runs the purge from the browser');
select tests.refused($q$select private.drop_event('dr3')$q$, 'no one drops an event without the checks');
reset role;
delete from events where id = 'dr3';
\echo 'data_rights.test.sql: all checks passed'
