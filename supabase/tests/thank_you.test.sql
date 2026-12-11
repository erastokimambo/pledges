-- Automatic thank-yous: who is thanked, credits, once per person, and access.
-- Runs after rls.test.sql and send_messages.test.sql (same database, tests.* helpers).

reset role;
\set host  '''90000000-0000-0000-0000-000000000009'''
\set nosy  '''91000000-0000-0000-0000-000000000009'''
insert into auth.users (id, email, email_confirmed_at) values (:host, 'host9@example.com', now()), (:nosy, 'nosy9@example.com', now());
insert into events (id, name, date, owner_id, member_ids, sms_credits)
  values ('evt', 'Harusi ya Rehema', '2027-03-20', :host, array[:host]::uuid[], 2);
update events set plan = 'event', sms_credits = 2 where id = 'evt';   -- cards need a paid plan
insert into contacts (id, event_id, name, phone, opted_out) values
  ('t1', 'evt', 'Asha Mushi', '0712000101', null),   -- paid through a pledge
  ('t2', 'evt', 'Baraka Kweka', '0712000102', null), -- paid directly, no pledge
  ('t3', 'evt', 'Chiku', '0712000103', null),        -- pledged, paid nothing
  ('t4', 'evt', 'Daudi', '0712000104', true),        -- paid, opted out
  ('t5', 'evt', 'Eliya', '', null),                  -- paid, no phone
  ('t6', 'evt', 'Faraja', '0712000106', null),       -- came to the wedding only
  ('t7', 'evt', 'Gift', '0712000107', null);         -- payment not matched yet
insert into pledges (id, event_id, contact_id, amount) values ('tp1', 'evt', 't1', 100000), ('tp3', 'evt', 't3', 50000);
insert into payments (id, event_id, pledge_id, contact_id, amount, status) values
  ('tpay1', 'evt', 'tp1', null, 60000, 'matched'),
  ('tpay2', 'evt', null, 't2', 20000, 'review'),
  ('tpay4', 'evt', null, 't4', 10000, 'matched'),
  ('tpay5', 'evt', null, 't5', 10000, 'matched'),
  ('tpay7', 'evt', null, 't7', 10000, 'unmatched');
insert into cards (id, code, event_id, contact_id, headcount, checked_in) values ('TCARD6', 'TCARD6', 'evt', 't6', 2, 2);

-- ======================================================== filling the text
select tests.is($q$select (private.tzs(1250000) = 'TZS 1,250,000')::int$q$, 1, 'money like the web app');
select tests.is($q$select (private.display_date('2027-03-20') = '20 Mar 2027')::int$q$, 1, 'date like the web app');
select tests.is($q$select (private.display_date('') = '')::int$q$, 1, 'no date, no text');
select tests.is($q$select (private.fill_template('Asante {name} kwa {paid} ({balance}) {event} {date}', 'sms', 'Asha Mushi', 'Harusi', '2027-03-20', 100000, 60000, null)
  = 'Asante Asha kwa TZS 60,000 (TZS 40,000) Harusi 20 Mar 2027 STOP kujiondoa')::int$q$, 1, 'template filled, SMS gets the opt-out');
select tests.is($q$select (private.fill_template('Asante {name}', 'whatsapp', 'Asha', '', '', 0, 0, null) = 'Asante Asha')::int$q$, 1, 'WhatsApp has no opt-out line');

-- ======================================================== the plan (committee)
set role authenticated;
select tests.login(:host);
select tests.ok($q$insert into thank_you_plans (id, event_id, body) values ('evt', 'evt', 'Asante {name} kwa mchango wa {paid}.')$q$, 'committee saves a thank-you plan');
select tests.refused($q$insert into thank_you_plans (id, event_id, body) values ('x', 'evt', 'x')$q$, 'one plan per event, keyed by the event');
select tests.refused($q$update thank_you_plans set include_paid = false, include_guests = false$q$, 'must thank someone');

select tests.login(:nosy);
select tests.is($q$select count(*) from thank_you_plans$q$, 0, 'outsider sees no plan');
select tests.refused($q$select send_thank_yous_now('evt')$q$, 'outsider cannot send');
select tests.refused($q$select private.run_due_thank_yous()$q$, 'only the job runs the schedule');

-- ======================================================== the hourly job
reset role;
select tests.login(null);
select tests.is($q$select jsonb_array_length(private.thank_you_items(t)) from thank_you_plans t$q$, 2, 'paid contributors with a phone who did not opt out');
-- Before the day after the event (10:00 Tanzania = 07:00 UTC on 21 Mar), nothing happens.
select tests.is($q$select private.run_due_thank_yous('2027-03-21 06:59:00+00')$q$, 0, 'not due yet');
select tests.is($q$select count(*) from messages where event_id = 'evt'$q$, 0, 'nothing queued early');

-- Due, with 2 credits for 2 people.
select tests.is($q$select private.run_due_thank_yous('2027-03-21 07:00:00+00')$q$, 1, 'due at 10:00 the day after');
select tests.is($q$select count(*) from messages where event_id = 'evt' and kind = 'thank_you' and status = 'queued'$q$, 2, 'two thank-yous queued');
select tests.is($q$select sms_credits from events where id = 'evt'$q$, 0, 'credits spent');
select tests.is($q$select (body = 'Asante Asha kwa mchango wa TZS 60,000. STOP kujiondoa')::int from messages where contact_id = 't1' and kind = 'thank_you'$q$, 1, 'message text');
select tests.is($q$select (status = 'done' and queued = 2)::int from thank_you_plans where id = 'evt'$q$, 1, 'plan marked done');

-- Running again thanks nobody twice and costs nothing.
select tests.is($q$select private.run_thank_you_plan('evt')$q$, 0, 'second run queues nothing');
select tests.is($q$select count(*) from messages where event_id = 'evt' and kind = 'thank_you'$q$, 2, 'still two');

-- Guests who came are added; out of credits, the plan waits.
update thank_you_plans set include_guests = true where id = 'evt';
select tests.is($q$select private.run_due_thank_yous('2027-03-21 08:05:00+00')$q$, 1, 'next hour runs again');
select tests.is($q$select (status = 'no_credits')::int from thank_you_plans where id = 'evt'$q$, 1, 'waits for credits');
select tests.is($q$select count(*) from messages where event_id = 'evt' and kind = 'thank_you'$q$, 2, 'nothing queued without credits');

-- After a top-up, a late payer and the guest are thanked on the next run.
update events set sms_credits = 10 where id = 'evt';
update payments set status = 'matched' where id = 'tpay7';
select tests.is($q$select private.run_due_thank_yous('2027-03-22 07:05:00+00')$q$, 1, 'runs after the top-up');
select tests.is($q$select count(*) from messages where event_id = 'evt' and kind = 'thank_you'$q$, 4, 'guest and late payer thanked');
select tests.is($q$select queued from thank_you_plans where id = 'evt'$q$, 4, 'plan counts everyone thanked');

-- 30 days on, the job stops; a disabled plan never runs.
select tests.is($q$select private.run_due_thank_yous('2027-04-21 07:05:00+00')$q$, 0, 'stops 30 days after');
update thank_you_plans set enabled = false where id = 'evt';
select tests.is($q$select private.run_due_thank_yous('2027-03-23 07:05:00+00')$q$, 0, 'disabled plan does not run');

-- ======================================================== send now (committee)
insert into contacts (id, event_id, name, phone) values ('t8', 'evt', 'Hawa', '0712000108');
insert into payments (id, event_id, contact_id, amount, status) values ('tpay8', 'evt', 't8', 5000, 'matched');
set role authenticated;
select tests.login(:host);
select tests.is($q$select (send_thank_yous_now('evt')->>'queued')::int$q$, 1, 'committee sends now');
select tests.is($q$select (send_thank_yous_now('evt')->>'queued')::int$q$, 0, 'pressing again sends nothing');

reset role;
select tests.login(null);
update events set status = 'closed' where id = 'evt';
set role authenticated;
select tests.login(:host);
select tests.refused($q$select send_thank_yous_now('evt')$q$, 'no sending on a closed event');
reset role;
\echo 'thank_you.test.sql: all checks passed'
