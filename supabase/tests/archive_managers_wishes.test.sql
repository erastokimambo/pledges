-- Archiving, managers, venue link and wishes. Runs after rls.test.sql and reuses its tests.* helpers.

\set own '''71000000-0000-0000-0000-000000000071'''
\set mgr '''72000000-0000-0000-0000-000000000072'''
\set mem '''73000000-0000-0000-0000-000000000073'''
\set out '''74000000-0000-0000-0000-000000000074'''
\set m2  '''75000000-0000-0000-0000-000000000075'''

reset role;
insert into auth.users (id, email, phone, email_confirmed_at, phone_confirmed_at) values
  (:own, 'own@example.com', '255713000001', now(), now()),
  (:mgr, 'mgr@example.com', null, now(), null),
  (:mem, 'mem@example.com', null, now(), null),
  (:out, 'out@example.com', null, now(), null),
  (:m2,  'm2@example.com',  null, now(), null);
insert into events (id, name, date, venue, owner_id, member_ids, plan)
  values ('am', 'Harusi ya Amani', '2026-01-10', 'Diamond Jubilee', :own, array[:own, :mgr, :mem]::uuid[], 'event');
insert into members (id, event_id, user_id, email, name, role, roles) values
  ('am_own@example.com', 'am', :own, 'own@example.com', 'Owner', 'owner', '{owner}'),
  ('am_mgr@example.com', 'am', :mgr, 'mgr@example.com', 'Mgr', 'member', '{member}');
insert into contacts (id, event_id, name, phone) values ('am_c1', 'am', 'Guest One', '+255713000099');
insert into cards (id, code, event_id, contact_id, guest_name, event_name, event_date, venue)
  values ('AMCODE01', 'AMCODE01', 'am', 'am_c1', 'Guest One', 'Harusi ya Amani', '2026-01-10', 'Diamond Jubilee');
update events set plan = 'free' where id = 'am';   -- Free: 2 committee, 1 manager
set role authenticated;

-- ======================================================== managers
select tests.login(:own);
select tests.ok($q$update members set role = 'manager', roles = '{manager}' where id = 'am_mgr@example.com'$q$, 'owner makes someone a manager');
select tests.ok($q$insert into members (id, event_id, email, name, role, roles) values ('am_mem@example.com', 'am', 'mem@example.com', 'Mem', 'member', '{member}')$q$, 'owner invites a plain member');
select tests.login(null);
reset role;
update members set user_id = :mem where id = 'am_mem@example.com';
set role authenticated;
select tests.login(:own);
select tests.refused($q$update members set role = 'manager', roles = '{manager}' where id = 'am_mem@example.com'$q$, 'Free plan allows one manager');
select tests.refused($q$update members set roles = '{member,owner}' where id = 'am_mem@example.com'$q$, 'nobody is made owner by editing a row');
select tests.refused($q$insert into members (id, event_id, email, name, role, roles) values ('am_m2@example.com', 'am', 'm2@example.com', 'M2', 'member', '{member}')$q$, 'the Free plan committee limit holds');
select tests.login(null);
reset role;
update events set plan = 'event' where id = 'am';
set role authenticated;
select tests.login(:own);
select tests.ok($q$update members set role = 'manager', roles = '{manager,treasurer}' where id = 'am_mem@example.com'$q$, 'Event plan allows more managers');
select tests.ok($q$update members set role = 'member', roles = '{member}' where id = 'am_mem@example.com'$q$, 'and back to a plain member');

select tests.login(:mgr);
select tests.ok($q$insert into members (id, event_id, email, name, role, roles) values ('am_m2@example.com', 'am', 'm2@example.com', 'M2', 'member', '{member}')$q$, 'manager invites');
select tests.ok($q$update events set name = 'Harusi ya Amani na Neema', venue_url = 'https://maps.google.com/?q=-6.8,39.28' where id = 'am'$q$, 'manager edits the event details and map link');
select tests.is($q$select count(*) from cards where venue_url = 'https://maps.google.com/?q=-6.8,39.28' and event_name = 'Harusi ya Amani na Neema'$q$, 1, 'cards follow the event');
select tests.refused($q$update events set venue_url = 'javascript:alert(1)' where id = 'am'$q$, 'map link must be https');

select tests.login(:mem);
select tests.is($q$select count(*) from events$q$, 1, 'plain member sees the event');
select tests.refused($q$update events set name = 'mine' where id = 'am'$q$, 'plain member cannot change the event details');
select tests.ok($q$update events set theme = '{"name":"Gold"}'::jsonb where id = 'am'$q$, 'plain member can still edit the theme');
select tests.refused($q$insert into members (id, event_id, email, name, role, roles) values ('am_y@example.com', 'am', 'y@example.com', 'Y', 'member', '{member}')$q$, 'plain member cannot invite');
select tests.is($q$with u as (update members set roles = '{treasurer}' where id = 'am_mgr@example.com' returning 1) select count(*) from u$q$, 0, 'plain member cannot change roles');
select tests.is($q$with d as (delete from members where id = 'am_mgr@example.com' returning 1) select count(*) from d$q$, 0, 'plain member cannot remove anyone');
select tests.refused($q$update events set member_ids = array_append(member_ids, '74000000-0000-0000-0000-000000000074'::uuid) where id = 'am'$q$, 'plain member cannot add people to the event');
select tests.ok($q$insert into contacts (id, event_id, name, phone) values ('am_c2', 'am', 'Two', '+255713000098')$q$, 'plain member still adds contributors');
select tests.refused($q$select archive_event('am')$q$, 'plain member cannot archive');

-- An invitee who is not a manager can still join by claim_invites.
select tests.login(:m2);
select tests.is($q$select claim_invites()$q$, 1, 'invitee joins');

-- ======================================================== archive reminder and archive
select tests.login(null);
reset role;
select tests.is($q$select private.run_archive_reminders('2026-04-09 12:00+03')$q$, 0, 'not due the day before 3 months');
select tests.is($q$select private.run_archive_reminders('2026-04-10 12:00+03')$q$, 1, 'due 3 months after the date');
select tests.is($q$select count(*) from messages where event_id = 'am' and kind = 'archive_reminder' and to_phone = '+255713000001' and credits = 0$q$, 1, 'owner texted for free');
select tests.is($q$select private.run_archive_reminders('2026-04-11 12:00+03')$q$, 0, 'not again the next day');
select tests.is($q$select count(*) from events where id = 'am' and status = 'active'$q$, 1, 'never archived by itself');
select tests.is($q$select private.run_archive_reminders('2026-05-11 12:00+03')$q$, 1, 'reminded again after 30 days');
set role authenticated;

select tests.login(:mgr);
select tests.refused($q$update events set archived_at = now() where id = 'am'$q$, 'archive only through archive_event');
select tests.ok($q$select archive_event('am')$q$, 'manager archives with one tap');
select tests.is($q$select count(*) from events where id = 'am' and status = 'closed' and archived_at is not null$q$, 1, 'archived');
select tests.refused($q$insert into contacts (id, event_id, name, phone) values ('am_c3', 'am', 'Three', '+255713000097')$q$, 'archived event is read-only');
select tests.is($q$select count(*) from audit where event_id = 'am' and action = 'archive_event'$q$, 1, 'archiving is audited');

select tests.login(null);
select tests.refused($q$select leave_wish('AMCODE01', 'Hongera!')$q$, 'no wishes on an archived event');

select tests.login(:own);
select tests.ok($q$select restore_event('am')$q$, 'owner restores');
select tests.is($q$select count(*) from events where id = 'am' and status = 'active' and archived_at is null$q$, 1, 'active again');

select tests.login(:out);
select tests.refused($q$select archive_event('am')$q$, 'outsider cannot archive');

-- ======================================================== wishes
select tests.login(null);
select tests.ok($q$select leave_wish('AMCODE01', '  Hongera sana maharusi!  ')$q$, 'guest leaves a wish');
select tests.refused($q$select leave_wish('AMCODE01', '   ')$q$, 'empty wish refused');
select tests.refused($q$select leave_wish('AMCODE01', repeat('x', 501))$q$, 'long wish refused');
select tests.refused($q$select leave_wish('NOPE', 'hi')$q$, 'unknown card refused');
select tests.is($q$select count(*) from card_wishes('AMCODE01') where body = 'Hongera sana maharusi!'$q$, 1, 'guest sees their own wish, trimmed');
select tests.is($q$select count(*) from wishes$q$, 0, 'signed-out caller lists no wishes');
select leave_wish('AMCODE01', 'two'), leave_wish('AMCODE01', 'three'), leave_wish('AMCODE01', 'four'), leave_wish('AMCODE01', 'five');
select tests.refused($q$select leave_wish('AMCODE01', 'six')$q$, 'at most 5 wishes per card');

select tests.login(:mem);
select tests.is($q$select count(*) from wishes where event_id = 'am'$q$, 5, 'committee reads wishes');
select tests.is($q$with u as (update wishes set hidden = true where body = 'two' returning 1) select count(*) from u$q$, 0, 'plain member cannot hide a wish');

select tests.login(:mgr);
select tests.is($q$with u as (update wishes set hidden = true where body = 'two' returning 1) select count(*) from u$q$, 1, 'manager hides a wish');
select tests.refused($q$update wishes set body = 'edited' where body = 'three'$q$, 'nobody edits a guest''s words');
select tests.is($q$with d as (delete from wishes where body = 'four' returning 1) select count(*) from d$q$, 1, 'manager deletes a wish');

select tests.login(:out);
select tests.is($q$select count(*) from wishes$q$, 0, 'outsider sees no wishes');

select tests.login(null);
select tests.ok($q$select forget_guest('AMCODE01')$q$, 'guest asks to be forgotten');
reset role;
select tests.is($q$select count(*) from wishes where event_id = 'am'$q$, 0, 'their wishes go too');

select 'archive_managers_wishes.test.sql: all checks passed' as result;
