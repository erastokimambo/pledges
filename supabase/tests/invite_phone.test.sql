-- Committee invites by phone number. Runs after rls.test.sql and reuses its tests.* helpers.

\set owner '''91000000-0000-0000-0000-000000000091'''
\set tel   '''92000000-0000-0000-0000-000000000092'''
\set tel2  '''93000000-0000-0000-0000-000000000093'''

reset role;
insert into auth.users (id, email, phone, email_confirmed_at, phone_confirmed_at) values
  (:owner, 'owner@example.com', null, now(), null),
  (:tel,   null, '255754000111', null, now()),   -- signs in by phone
  (:tel2,  null, '255754000222', null, null);    -- phone not confirmed
insert into events (id, name, owner_id, member_ids, plan) values ('ip', 'Send-off ya Neema', :owner, array[:owner]::uuid[], 'event');
insert into members (id, event_id, user_id, email, name, role) values ('ip_owner@example.com', 'ip', :owner, 'owner@example.com', 'Owner', 'owner');
set role authenticated;

select tests.login(:owner);
select tests.ok($q$insert into members (id, event_id, phone, name, role) values ('ip_+255754000111', 'ip', '+255754000111', 'Juma', 'treasurer')$q$, 'owner invites by phone');
select tests.ok($q$insert into members (id, event_id, phone, name, role) values ('ip_+255754000222', 'ip', '+255754000222', 'Neema', 'member')$q$, 'owner invites a second phone');
select tests.refused($q$insert into members (id, event_id, phone, name, role) values ('ip_whatever', 'ip', '+255754000333', 'X', 'member')$q$, 'a phone invite must be keyed by the number');
select tests.refused($q$insert into members (id, event_id, phone, name, role) values ('ip_0754', 'ip', '0754', 'X', 'member')$q$, 'a phone invite needs a full +number');
select tests.refused($q$insert into members (id, event_id, name, role) values ('ip_', 'ip', 'Nobody', 'member')$q$, 'an invite needs a phone or an email');

select tests.login(:tel);
select tests.is($q$select count(*) from members$q$, 1, 'phone invitee sees only his own invite');
select tests.is($q$select count(*) from events$q$, 0, 'phone invitee does not see the event before joining');
select tests.is($q$select claim_invites()$q$, 1, 'signing in with that phone joins the event');
select tests.is($q$select count(*) from events$q$, 1, 'and now he sees it');
select tests.is($q$select claim_invites()$q$, 0, 'claiming twice joins nothing new');

select tests.login(:tel2);
select tests.is($q$select claim_invites()$q$, 0, 'an unconfirmed phone claims nothing');
select tests.is($q$select count(*) from members$q$, 0, 'and sees no invite');
select 'invite_phone.test.sql: all checks passed' as result;
