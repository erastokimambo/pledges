-- Access tests: each rule from the old firestore.rules, checked against the Postgres policies.
-- Run by supabase/tests/run.sh after the migrations. Any failed check stops the run with an error.

\set alice  '''a0000000-0000-0000-0000-00000000000a'''
\set bob    '''b0000000-0000-0000-0000-00000000000b'''
\set carol  '''c0000000-0000-0000-0000-00000000000c'''
\set dan    '''d0000000-0000-0000-0000-00000000000d'''
\set admin  '''e0000000-0000-0000-0000-00000000000e'''
\set phil   '''f0000000-0000-0000-0000-00000000000f'''
\set ivy    '''10000000-0000-0000-0000-000000000001'''

create schema tests;
grant usage on schema tests to anon, authenticated;

-- Runs a statement that must succeed.
create function tests.ok(q text, label text) returns void language plpgsql as $$
begin
  execute q;
exception when others then
  raise exception 'FAIL (should be allowed): % [%: %]', label, sqlstate, sqlerrm;
end $$;

-- Runs a statement that must be refused with an error.
create function tests.refused(q text, label text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    return;
  end;
  raise exception 'FAIL (should be refused): %', label;
end $$;

-- Runs a query returning one number and compares it.
create function tests.is(q text, expected bigint, label text) returns void language plpgsql as $$
declare got bigint;
begin
  execute q into got;
  if got is distinct from expected then
    raise exception 'FAIL: % (expected %, got %)', label, expected, got;
  end if;
end $$;

grant execute on all functions in schema tests to anon, authenticated;

-- Signs in as a user (or anon when null) for the statements that follow.
create function tests.login(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when who is null then '' else json_build_object('sub', who, 'role', 'authenticated')::text end, false);
end $$;
grant execute on function tests.login(uuid) to anon, authenticated;

insert into auth.users (id, email, phone, email_confirmed_at, phone_confirmed_at) values
  (:alice, 'alice@example.com', null, now(), null),
  (:bob,   'bob@example.com',   null, now(), null),
  (:carol, 'carol@example.com', null, now(), null),
  (:dan,   'dan@example.com',   null, null,  null),            -- email not confirmed yet
  (:admin, 'Kimambo.Erasto@gmail.com', null, now(), null),     -- super admin (case-insensitive)
  (:phil,  null, '255712345678', null, now()),                 -- signed up by phone
  (:ivy,   'ivy@example.com',   null, now(), null);            -- invited, not joined yet

-- ======================================================== events
set role authenticated;

select tests.login(:alice);
select tests.ok($q$insert into events (id, name, owner_id, member_ids) values ('ev1', 'Harusi', 'a0000000-0000-0000-0000-00000000000a', array['a0000000-0000-0000-0000-00000000000a']::uuid[])$q$, 'confirmed user creates an event');
select tests.ok($q$insert into members (id, event_id, user_id, email, name, role) values ('ev1_alice@example.com', 'ev1', 'a0000000-0000-0000-0000-00000000000a', 'alice@example.com', 'Alice', 'owner')$q$, 'owner adds own member record');
-- A new event's credits are set by the database (Free plan's SMS), whatever the client sends; see plans.test.sql.
select tests.ok($q$insert into events (id, name, owner_id, member_ids, sms_credits) values ('ev2', 'x', 'a0000000-0000-0000-0000-00000000000a', array['a0000000-0000-0000-0000-00000000000a']::uuid[], 100)$q$, 'event created with credits asked for');
select tests.is($q$select sms_credits from events where id = 'ev2'$q$, 20, 'cannot create an event with extra credits');
reset role;
delete from events where id = 'ev2';
set role authenticated;
select tests.refused($q$insert into events (id, name, owner_id, member_ids) values ('ev3', 'x', 'b0000000-0000-0000-0000-00000000000b', array['b0000000-0000-0000-0000-00000000000b']::uuid[])$q$, 'cannot create an event for someone else');
select tests.refused($q$insert into events (id, name, owner_id, member_ids, status) values ('ev4', 'x', 'a0000000-0000-0000-0000-00000000000a', array['a0000000-0000-0000-0000-00000000000a']::uuid[], 'closed')$q$, 'new event must be active');

select tests.login(:dan);
select tests.refused($q$insert into events (id, name, owner_id, member_ids) values ('evd', 'x', 'd0000000-0000-0000-0000-00000000000d', array['d0000000-0000-0000-0000-00000000000d']::uuid[])$q$, 'unconfirmed email cannot create an event');

select tests.login(:phil);
select tests.ok($q$insert into events (id, name, owner_id, member_ids) values ('evp', 'Sendoff', 'f0000000-0000-0000-0000-00000000000f', array['f0000000-0000-0000-0000-00000000000f']::uuid[])$q$, 'phone-confirmed user creates an event');

-- Alice invites Bob and Ivy; Bob has joined (as if claimed), Ivy not yet.
select tests.login(:alice);
select tests.ok($q$insert into members (id, event_id, email, name, role) values ('ev1_bob@example.com', 'ev1', 'bob@example.com', 'Bob', 'treasurer')$q$, 'committee invites by email');
select tests.ok($q$insert into members (id, event_id, email, name, role) values ('ev1_ivy@example.com', 'ev1', 'ivy@example.com', 'Ivy', 'member')$q$, 'committee invites Ivy');
select tests.refused($q$insert into members (id, event_id, email, name) values ('wrong-id', 'ev1', 'x@example.com', 'X')$q$, 'invite id must be <eventId>_<email>');
select tests.ok($q$update members set user_id = 'b0000000-0000-0000-0000-00000000000b' where id = 'ev1_bob@example.com'$q$, 'committee links a member');
select tests.ok($q$update events set member_ids = member_ids || 'b0000000-0000-0000-0000-00000000000b'::uuid where id = 'ev1'$q$, 'committee adds a member id');

select tests.is($q$select count(*) from events$q$, 1, 'alice sees only her event');
select tests.ok($q$update events set name = 'Harusi ya Neema', sms_credits = 0 where id = 'ev1'$q$, 'committee edits details');
select tests.refused($q$update events set sms_credits = 500 where id = 'ev1'$q$, 'committee cannot add credits');
select tests.refused($q$update events set status = 'closed' where id = 'ev1'$q$, 'committee cannot close or reopen');
select tests.refused($q$update events set owner_id = 'b0000000-0000-0000-0000-00000000000b' where id = 'ev1'$q$, 'committee cannot change owner');
select tests.is($q$with d as (delete from events where id = 'ev1' returning 1) select count(*) from d$q$, 0, 'committee cannot delete an event');

select tests.login(:carol);
select tests.is($q$select count(*) from events$q$, 0, 'outsider sees no events');
select tests.is($q$with u as (update events set name = 'hacked' where id = 'ev1' returning 1) select count(*) from u$q$, 0, 'outsider cannot edit');
select tests.is($q$select count(*) from members$q$, 0, 'outsider sees no members');
select tests.refused($q$insert into members (id, event_id, email, name, role, user_id) values ('ev1_carol@example.com', 'ev1', 'carol@example.com', 'C', 'owner', 'c0000000-0000-0000-0000-00000000000c')$q$, 'outsider cannot add herself as owner');

select tests.login(:admin);
select tests.is($q$select count(*) from events$q$, 2, 'super admin sees every event');
-- Cards and committee size depend on the plan (plans.test.sql); put ev1 on Event for the access tests below.
select tests.ok($q$select public.set_event_plan('ev1', 'event')$q$, 'super admin sets a plan');
select tests.ok($q$update events set sms_credits = 500, whatsapp_credits = 100 where id = 'ev1'$q$, 'super admin adds credits');

-- Committee spends credits.
select tests.login(:bob);
select tests.is($q$select count(*) from events$q$, 1, 'joined member sees the event');
select tests.ok($q$update events set sms_credits = 490 where id = 'ev1'$q$, 'committee spends credits');

-- ======================================================== invites
select tests.login(:ivy);
select tests.is($q$select count(*) from members$q$, 1, 'invitee sees her own invite');
select tests.is($q$select count(*) from events$q$, 0, 'invitee does not see the event before joining');
select tests.is($q$select claim_invites()$q$, 1, 'invitee claims one invite');
select tests.is($q$select count(*) from events$q$, 1, 'invitee sees the event after joining');
select tests.is($q$select claim_invites()$q$, 0, 'claiming twice joins nothing new');

select tests.login(:dan);
select tests.is($q$select claim_invites()$q$, 0, 'unconfirmed email claims nothing');

-- ======================================================== event data
select tests.login(:bob);
select tests.ok($q$insert into contacts (id, event_id, name, phone) values ('c1', 'ev1', 'Mama Neema', '+255700000001')$q$, 'committee adds a contact');
select tests.ok($q$insert into pledges (id, event_id, contact_id, amount) values ('p1', 'ev1', 'c1', 100000)$q$, 'committee adds a pledge');
select tests.ok($q$insert into payments (id, event_id, amount, recorded_by) values ('pay1', 'ev1', 50000, 'b0000000-0000-0000-0000-00000000000b')$q$, 'committee records a payment');
select tests.ok($q$insert into budget_items (id, event_id, description) values ('b1', 'ev1', 'Ukumbi')$q$, 'committee adds a budget item');
select tests.refused($q$insert into messages (id, event_id, contact_id, channel, body) values ('m0', 'ev1', 'c1', 'sms', 'Asante')$q$, 'messages are only added through queue_messages (which spends credits)');
select tests.is($q$select queue_messages('ev1', 'sms', 'thank_you', '[{"id": "m1", "contact_id": "c1", "body": "Asante"}]')$q$, 1, 'committee queues a message and spends one credit');
select tests.refused($q$insert into messages (id, event_id, contact_id, channel, body, status) values ('m2', 'ev1', 'c1', 'sms', 'x', 'sent')$q$, 'cannot add a message as already sent');
select tests.refused($q$update messages set status = 'sent' where id = 'm1'$q$, 'committee cannot mark messages sent');
select tests.ok($q$insert into audit (id, event_id, actor_id, action) values ('a1', 'ev1', 'b0000000-0000-0000-0000-00000000000b', 'add_contact')$q$, 'committee writes audit');
select tests.refused($q$insert into audit (id, event_id, actor_id, action) values ('a2', 'ev1', 'a0000000-0000-0000-0000-00000000000a', 'x')$q$, 'audit actor must be yourself');
select tests.refused($q$update contacts set event_id = 'evp' where id = 'c1'$q$, 'a row cannot move to another event');
select tests.ok($q$insert into cards (id, code, event_id, contact_id, rsvp) values ('CODE2345', 'CODE2345', 'ev1', 'c1', 'pending')$q$, 'committee issues a card');
select tests.refused($q$insert into cards (id, code, event_id, contact_id) values ('X1', 'OTHER', 'ev1', 'c1')$q$, 'card id must be its code');

select tests.login(:carol);
select tests.is($q$select count(*) from contacts$q$, 0, 'outsider sees no contacts');
select tests.is($q$select count(*) from cards$q$, 0, 'outsider cannot list cards');
select tests.refused($q$insert into contacts (id, event_id, name) values ('c9', 'ev1', 'x')$q$, 'outsider cannot add contacts');
select tests.is($q$with d as (delete from pledges returning 1) select count(*) from d$q$, 0, 'outsider cannot delete pledges');

-- Committee cannot delete the owner record, but can remove others.
select tests.login(:bob);
select tests.is($q$with d as (delete from members where id = 'ev1_alice@example.com' returning 1) select count(*) from d$q$, 0, 'owner record cannot be removed');

-- A closed event is read-only for the committee.
select tests.login(:admin);
select tests.ok($q$update events set status = 'closed' where id = 'ev1'$q$, 'super admin closes the event');
select tests.login(:bob);
select tests.is($q$select count(*) from contacts$q$, 1, 'committee still reads a closed event');
select tests.refused($q$insert into contacts (id, event_id, name) values ('c2', 'ev1', 'x')$q$, 'no new contacts on a closed event');
select tests.is($q$with u as (update pledges set amount = 1 returning 1) select count(*) from u$q$, 0, 'no edits on a closed event');
select tests.refused($q$insert into cards (id, code, event_id, contact_id) values ('ZZZZ', 'ZZZZ', 'ev1', 'c1')$q$, 'no new cards on a closed event');
select tests.login(:admin);
select tests.ok($q$update events set status = 'active' where id = 'ev1'$q$, 'super admin reopens');

-- ======================================================== guest card page (no sign-in)
reset role;
set role anon;
select tests.login(null);
select tests.is($q$select count(*) from get_card('CODE2345')$q$, 1, 'guest opens a card by its code');
select tests.is($q$select count(*) from get_card('NOPE')$q$, 0, 'unknown code finds nothing');
select tests.refused($q$select count(*) from cards$q$, 'guest cannot list cards');
select tests.refused($q$select count(*) from events$q$, 'guest cannot read events');
select tests.is($q$select rsvp('CODE2345', 'yes')::int$q$, 1, 'guest RSVPs yes');
select tests.refused($q$select rsvp('CODE2345', 'perhaps')$q$, 'RSVP must be yes, no or maybe');
select tests.is($q$select rsvp('NOPE', 'no')::int$q$, 0, 'RSVP to unknown code changes nothing');
select tests.refused($q$select claim_invites()$q$, 'guest cannot claim invites');

-- ======================================================== settings (public prices)
select tests.is($q$select count(*) from settings$q$, 0, 'guest reads settings');
select tests.refused($q$insert into settings (key, value) values ('pricing', '{}')$q$, 'guest cannot write settings');
reset role;
set role authenticated;
select tests.login(:alice);
select tests.refused($q$insert into settings (key, value) values ('pricing', '{}')$q$, 'normal user cannot write settings');
select tests.login(:admin);
select tests.ok($q$insert into settings (key, value) values ('pricing', '{"event": 300000}')$q$, 'super admin saves prices');
select tests.ok($q$update settings set value = '{"event": 350000}' where key = 'pricing'$q$, 'super admin updates prices');
reset role;
set role anon;
select tests.is($q$select (value->>'event')::bigint from settings where key = 'pricing'$q$, 350000, 'guest sees the new prices');

-- An unconfirmed email is never a super admin, even with an admin address.
reset role;
update auth.users set email_confirmed_at = null where id = :admin;
set role authenticated;
select tests.login(:admin);
select tests.is($q$select count(*) from events$q$, 0, 'unconfirmed admin email has no admin access');

reset role;
\echo 'rls.test.sql: all checks passed'
