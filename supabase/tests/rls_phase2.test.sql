-- Phase 2 access tests: venue check-in and committee meetings. Runs after rls.test.sql and reuses its tests.* helpers.

\set kim   '''20000000-0000-0000-0000-000000000002'''
\set usher '''30000000-0000-0000-0000-000000000003'''
\set out   '''40000000-0000-0000-0000-000000000004'''

reset role;
insert into auth.users (id, email, email_confirmed_at) values
  (:kim, 'kim@example.com', now()), (:usher, 'usher@example.com', now()), (:out, 'out@example.com', now());
-- Cards need a paid plan (plans.test.sql).
insert into events (id, name, owner_id, member_ids, plan) values
  ('p2', 'Harusi ya Kim', :kim, array[:kim, :usher]::uuid[], 'event');
insert into contacts (id, event_id, name, phone) values ('p2c1', 'p2', 'Bi Asha', '+255700000010');
insert into cards (id, code, event_id, contact_id, headcount, guest_name) values ('KIM23456', 'KIM23456', 'p2', 'p2c1', 2, 'Bi Asha');

set role authenticated;

-- ======================================================== check-in
select tests.login(:usher);
select tests.is($q$select (check_in('op1', 'KIM23456', 1)->>'checked_in')::int$q$, 1, 'usher checks one person in');
select tests.is($q$select (check_in('op1', 'KIM23456', 1)->>'checked_in')::int$q$, 1, 'replaying the same scan counts nothing');
select tests.is($q$select (check_in('op1', 'KIM23456', 1)->>'status' = 'repeat')::int$q$, 1, 'replay is reported as a repeat');
select tests.is($q$select (check_in('op2', ' kim23456 ', 1)->>'status' = 'ok')::int$q$, 1, 'code is matched without case or spaces');
select tests.is($q$select (check_in('op3', 'KIM23456', 1)->>'status' = 'over')::int$q$, 1, 'going past the headcount is recorded and flagged');
select tests.is($q$select (check_in('op4', 'NOPE', 1)->>'status' = 'unknown')::int$q$, 1, 'unknown code');
select tests.refused($q$select check_in('op5', 'KIM23456', 0)$q$, 'must check in at least one person');
select tests.is($q$select count(*) from check_ins$q$, 3, 'committee reads the scans');
select tests.refused($q$insert into check_ins (id, event_id, card_id, people) values ('x', 'p2', 'KIM23456', 1)$q$, 'scans are written only through check_in()');
select tests.is($q$select undo_check_in('op3')$q$, 2, 'usher takes back a mistaken scan');
select tests.is($q$select count(*) from check_ins$q$, 2, 'undone scan is gone');
select tests.is($q$select coalesce(undo_check_in('op3'), -1)$q$, -1, 'undoing twice does nothing');

select tests.login(:out);
select tests.refused($q$select check_in('op9', 'KIM23456', 1)$q$, 'outsider cannot check guests in');
select tests.refused($q$select undo_check_in('op2')$q$, 'outsider cannot undo');
select tests.is($q$select count(*) from check_ins$q$, 0, 'outsider sees no scans');

reset role;
set role anon;
select tests.login(null);
select tests.refused($q$select check_in('op9', 'KIM23456', 1)$q$, 'guest cannot check in');
reset role;
set role authenticated;

-- ======================================================== meetings
select tests.login(:usher);
select tests.ok($q$insert into meetings (id, event_id, title, starts_at) values ('mt1', 'p2', 'Kikao cha kwanza', now())$q$, 'committee schedules a meeting');
select tests.ok($q$update meetings set minutes = 'Tumekubaliana ukumbi', status = 'held', attendee_ids = array['p2_kim@example.com'], actions = '[{"id":"a1","text":"Lipa ukumbi","done":false}]' where id = 'mt1'$q$, 'committee records minutes and actions');
select tests.refused($q$update meetings set actions = '{}' where id = 'mt1'$q$, 'actions must be a list');
select tests.refused($q$update meetings set event_id = 'ev1' where id = 'mt1'$q$, 'a meeting cannot move to another event');
select tests.is($q$select count(*) from meetings$q$, 1, 'committee reads meetings');

select tests.login(:out);
select tests.is($q$select count(*) from meetings$q$, 0, 'outsider sees no meetings');
select tests.refused($q$insert into meetings (id, event_id, title, starts_at) values ('mt2', 'p2', 'x', now())$q$, 'outsider cannot add a meeting');
select tests.is($q$with u as (update meetings set minutes = 'x' returning 1) select count(*) from u$q$, 0, 'outsider cannot edit minutes');

reset role;
set role anon;
select tests.login(null);
select tests.refused($q$select count(*) from meetings$q$, 'guest cannot read meetings');

reset role;
update events set status = 'closed' where id = 'p2';
set role authenticated;
select tests.login(:usher);
select tests.refused($q$select check_in('op10', 'KIM23456', 1)$q$, 'no check-in on a closed event');
select tests.is($q$select count(*) from meetings$q$, 1, 'committee still reads meetings of a closed event');
select tests.is($q$with u as (update meetings set minutes = 'x' returning 1) select count(*) from u$q$, 0, 'no edits to meetings of a closed event');

reset role;
select tests.is($q$select checked_in from cards where id = 'KIM23456'$q$, 2, 'card total matches the scans');
\echo 'rls_phase2.test.sql: all checks passed'
