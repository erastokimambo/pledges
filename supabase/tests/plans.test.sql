-- Plan limits and manual payments (migrations/20261212030000_plans.sql).
-- Runs after rls.test.sql, so it reuses its users and tests.* helpers.

\set alice  '''a0000000-0000-0000-0000-00000000000a'''
\set bob    '''b0000000-0000-0000-0000-00000000000b'''
\set carol  '''c0000000-0000-0000-0000-00000000000c'''
\set admin  '''e0000000-0000-0000-0000-00000000000e'''

reset role;
update auth.users set email_confirmed_at = now() where id = :admin;
delete from public.settings;

-- ======================================================== a new event starts on Free
set role authenticated;
select tests.login(:alice);
select tests.ok($q$insert into events (id, name, owner_id, member_ids, plan) values ('pl1', 'Harusi', 'a0000000-0000-0000-0000-00000000000a', array['a0000000-0000-0000-0000-00000000000a']::uuid[], 'plus')$q$, 'creates an event');
select tests.is($q$select count(*) from events where id = 'pl1' and plan = 'free'$q$, 1, 'new event is on Free whatever the client asks');
select tests.is($q$select sms_credits from events where id = 'pl1'$q$, 20, 'Free includes 20 SMS');
select tests.refused($q$update events set plan = 'plus' where id = 'pl1'$q$, 'committee cannot change its own plan');
select tests.refused($q$select public.set_event_plan('pl1', 'plus')$q$, 'committee cannot call set_event_plan');
select tests.refused($q$select private.apply_plan('pl1', 'plus')$q$, 'nobody signed in can call apply_plan');

-- ======================================================== Free limits
select tests.ok($q$insert into members (id, event_id, user_id, email, name, role) values ('pl1_alice@example.com', 'pl1', 'a0000000-0000-0000-0000-00000000000a', 'alice@example.com', 'Alice', 'owner')$q$, 'owner record (does not count)');
select tests.ok($q$insert into members (id, event_id, email, name) values ('pl1_m1@example.com', 'pl1', 'm1@example.com', 'M1')$q$, 'committee member 1');
select tests.ok($q$insert into members (id, event_id, email, name) values ('pl1_m2@example.com', 'pl1', 'm2@example.com', 'M2')$q$, 'committee member 2');
select tests.refused($q$insert into members (id, event_id, email, name) values ('pl1_m3@example.com', 'pl1', 'm3@example.com', 'M3')$q$, 'Free allows only 2 committee members');

select tests.ok($q$insert into contacts (id, event_id, name) select 'plc' || g, 'pl1', 'Guest ' || g from generate_series(1, 50) g$q$, '50 contributors on Free');
select tests.refused($q$insert into contacts (id, event_id, name) values ('plc51', 'pl1', 'One too many')$q$, 'Free allows only 50 contributors');

select tests.refused($q$insert into cards (id, code, event_id, contact_id) values ('PLCARD01', 'PLCARD01', 'pl1', 'plc1')$q$, 'no invitation cards on Free');
select tests.ok($q$insert into payments (id, event_id, amount, source) values ('plp1', 'pl1', 10000, 'manual')$q$, 'manual payments on Free');
select tests.refused($q$insert into payments (id, event_id, amount, source) values ('plp2', 'pl1', 10000, 'pasted_sms')$q$, 'no SMS matching on Free');

-- ======================================================== manual payment for an upgrade
select tests.refused($q$select * from public.request_order('pl1', 'plan', 'event', null, 'mpesa', '255700000000', 'ab')$q$, 'needs a real reference');
select tests.refused($q$select * from public.request_order('pl1', 'plan', 'free', null, 'mpesa', '', 'QWE123RTY')$q$, 'cannot buy the plan it is on');
select tests.ok($q$select * from public.request_order('pl1', 'plan', 'event', null, 'mpesa', '255700000000', 'qwe123rty')$q$, 'committee records a plan payment');
select tests.is($q$select amount from orders where reference = 'QWE123RTY'$q$, 300000, 'Event costs 300,000 from Free');
select tests.refused($q$select * from public.request_order('pl1', 'sms', null, 500, 'mpesa', '', 'QWE123RTY')$q$, 'a reference pays for one order only');
select tests.refused($q$select * from public.request_order('pl1', 'sms', null, 123, 'mpesa', '', 'ZXC987VBN')$q$, 'only bundles on sale');
select tests.ok($q$select * from public.request_order('pl1', 'sms', null, 500, 'airtel', '', 'ZXC987VBN')$q$, 'committee records an SMS bundle payment');
select tests.is($q$select amount from orders where reference = 'ZXC987VBN'$q$, 17500, '500 SMS cost 17,500');
select tests.refused($q$insert into orders (id, event_id, kind, plan, amount, reference) values ('x', 'pl1', 'plan', 'plus', 0, 'FREEBIE01')$q$, 'cannot write orders directly');
select tests.refused($q$update orders set status = 'paid'$q$, 'cannot mark own order paid');
select tests.refused($q$select public.confirm_order((select id from orders where reference = 'QWE123RTY'))$q$, 'committee cannot confirm');

select tests.login(:carol);
select tests.is($q$select count(*) from orders$q$, 0, 'outsider sees no orders');
select tests.refused($q$select * from public.request_order('pl1', 'sms', null, 500, 'mpesa', '', 'CAROL1234')$q$, 'outsider cannot order for the event');

-- Super admin confirms.
select tests.login(:admin);
select tests.is($q$select count(*) from orders where status = 'pending'$q$, 2, 'super admin sees pending orders');
select tests.is($q$select public.confirm_order((select id from orders where reference = 'QWE123RTY'))$q$, 180, 'confirming Event adds 200-20 SMS');
select tests.is($q$select count(*) from events where id = 'pl1' and plan = 'event' and sms_credits = 200$q$, 1, 'event is now on Event with 200 SMS');
select tests.refused($q$select public.confirm_order((select id from orders where reference = 'QWE123RTY'))$q$, 'an order is confirmed once');
select tests.is($q$select public.confirm_order((select id from orders where reference = 'ZXC987VBN'))$q$, 500, 'bundle adds 500 SMS');
select tests.is($q$select sms_credits from events where id = 'pl1'$q$, 700, 'credits now 700');
select tests.is($q$select count(*) from audit where event_id = 'pl1' and action = 'order.paid'$q$, 2, 'confirmations are audited');

-- ======================================================== Event limits
select tests.login(:alice);
select tests.ok($q$insert into members (id, event_id, email, name) values ('pl1_m3@example.com', 'pl1', 'm3@example.com', 'M3')$q$, 'third committee member on Event');
select tests.ok($q$insert into contacts (id, event_id, name) values ('plc51', 'pl1', 'Now allowed')$q$, '51st contributor on Event');
select tests.ok($q$insert into cards (id, code, event_id, contact_id) values ('PLCARD01', 'PLCARD01', 'pl1', 'plc1')$q$, 'cards on Event');
select tests.ok($q$insert into payments (id, event_id, amount, source) values ('plp2', 'pl1', 10000, 'pasted_sms')$q$, 'SMS matching on Event');

-- Upgrading Event -> Plus pays the difference; a rejected reference can be used again.
select tests.ok($q$select * from public.request_order('pl1', 'plan', 'plus', null, 'mpesa', '', 'PLUS00001')$q$, 'records a Plus payment');
select tests.is($q$select amount from orders where reference = 'PLUS00001'$q$, 300000, 'Plus from Event costs the difference');
select tests.login(:admin);
select tests.ok($q$select public.reject_order((select id from orders where reference = 'PLUS00001'), 'not received')$q$, 'super admin rejects');
select tests.is($q$select count(*) from events where id = 'pl1' and plan = 'event'$q$, 1, 'rejecting changes nothing');
select tests.login(:alice);
select tests.ok($q$select * from public.request_order('pl1', 'plan', 'plus', null, 'mpesa', '', 'PLUS00001')$q$, 'rejected reference can be entered again');

-- ======================================================== limits and prices come from the saved pricing
select tests.login(:admin);
select tests.ok($q$insert into settings (key, value) values ('pricing', '{"plans": [{"id": "free", "price": 0, "limits": {"contributors": 51}}, {"id": "event", "price": 250000}, {"id": "plus", "price": 500000}], "smsBundles": [{"sms": 1000, "price": 30000}]}')$q$, 'super admin saves pricing with limits');
select tests.is($q$select (private.plan_limits('free') ->> 'contributors')::int$q$, 51, 'saved limit overrides the default');
select tests.is($q$select (private.plan_limits('free') ->> 'committee')::int$q$, 2, 'unsaved limits keep the default');
select tests.is($q$select private.plan_price('plus')$q$, 500000, 'saved plan price');
select tests.is($q$select count(*) from (select private.sms_bundle_price(500) p) x where p is null$q$, 1, 'bundles not in the saved list are off sale');
select tests.is($q$select private.sms_bundle_price(1000)$q$, 30000, 'saved bundle price');
select tests.ok($q$select public.set_event_plan('pl1', 'plus')$q$, 'super admin sets Plus by hand');
select tests.ok($q$insert into contacts (id, event_id, name) select 'plx' || g, 'pl1', 'G' || g from generate_series(1, 400) g$q$, 'Plus has no contributor limit');

reset role;
\echo 'plans.test.sql: all checks passed'
