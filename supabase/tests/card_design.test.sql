-- Card design for a fee (migrations/20261219000000_card_design_orders.sql).
-- Runs after rls.test.sql, so it reuses its users and tests.* helpers.

\set alice  '''a0000000-0000-0000-0000-00000000000a'''
\set carol  '''c0000000-0000-0000-0000-00000000000c'''
\set admin  '''e0000000-0000-0000-0000-00000000000e'''

reset role;
update auth.users set email_confirmed_at = now() where id = :admin;
delete from public.settings where key = 'pricing';

set role authenticated;
select tests.login(:alice);
select tests.ok($q$insert into events (id, name, owner_id, member_ids) values ('cd1', 'Send-off', 'a0000000-0000-0000-0000-00000000000a', array['a0000000-0000-0000-0000-00000000000a']::uuid[])$q$, 'creates an event');

-- ======================================================== committee asks for a card design
select tests.refused($q$select * from public.request_order('cd1', 'design', null, null, 'mpesa', '', 'DESIGN001')$q$, 'a design needs a brief');
select tests.refused($q$select * from public.request_order('cd1', 'design', null, null, 'mpesa', '', 'DESIGN001', '   ')$q$, 'a blank brief is not a brief');
select tests.ok($q$select * from public.request_order('cd1', 'design', null, null, 'mpesa', '255700000000', 'design001', 'Gold and navy, our photo, Kiswahili wording')$q$, 'committee records a card design payment');
select tests.is($q$select amount from orders where reference = 'DESIGN001'$q$, 50000, 'card design costs 50,000 by default');
select tests.is($q$select count(*) from orders where reference = 'DESIGN001' and kind = 'design' and brief like 'Gold and navy%' and plan is null and sms is null$q$, 1, 'the brief is kept, no plan or SMS');
select tests.refused($q$select * from public.request_order('cd1', 'sms', null, 500, 'mpesa', '', 'DESIGN001')$q$, 'the reference pays for one order only');
select tests.ok($q$select * from public.request_order('cd1', 'sms', null, 500, 'mpesa', '', 'OLDCALL01')$q$, 'the seven-argument call still works');

select tests.login(:carol);
select tests.refused($q$select * from public.request_order('cd1', 'design', null, null, 'mpesa', '', 'CAROLDES1', 'Pink')$q$, 'outsider cannot order a design for the event');

-- ======================================================== confirming changes nothing on the event
select tests.login(:admin);
select tests.is($q$select public.confirm_order((select id from orders where reference = 'DESIGN001'))$q$, 0, 'confirming a design adds no SMS');
select tests.is($q$select count(*) from events where id = 'cd1' and plan = 'free' and sms_credits = 20$q$, 1, 'event plan and SMS unchanged');
select tests.is($q$select count(*) from orders where reference = 'DESIGN001' and status = 'paid'$q$, 1, 'design order is paid');
select tests.ok($q$select public.reject_order((select id from orders where reference = 'OLDCALL01'), 'test')$q$, 'clears the bundle order');

-- ======================================================== the fee comes from the saved pricing
select tests.ok($q$insert into settings (key, value) values ('pricing', '{"plans": [], "cardDesign": 75000}')$q$, 'super admin saves a card design fee');
select tests.is($q$select private.card_design_price()$q$, 75000, 'saved card design fee');

reset role;
delete from public.settings where key = 'pricing';
\echo 'card_design.test.sql: all checks passed'
