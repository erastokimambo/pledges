-- Card opened / maybe / arrival times, and automatic messages (acknowledgements, reminders, daily summary).
-- Runs after rls.test.sql and send_messages.test.sql (same database, tests.* helpers).

reset role;
update messages set status = 'sent';
\set host  '''9a000000-0000-0000-0000-00000000000a'''
\set nosy  '''9b000000-0000-0000-0000-00000000000b'''
insert into auth.users (id, email, email_confirmed_at) values (:host, 'hosta@example.com', now()), (:nosy, 'nosya@example.com', now());
insert into events (id, name, date, owner_id, member_ids, sms_credits)
  values ('eva', 'Harusi ya Neema', '2027-05-01', :host, array[:host]::uuid[], 10);
update events set plan = 'event', sms_credits = 10 where id = 'eva';
insert into contacts (id, event_id, name, phone, opted_out) values
  ('a1', 'eva', 'Asha Mushi', '+255712000201', null),   -- owes 40,000
  ('a2', 'eva', 'Baraka', '+255712000202', null),       -- paid in full
  ('a3', 'eva', 'Chiku', '+255712000203', true);        -- owes, opted out
insert into pledges (id, event_id, contact_id, amount) values
  ('ap1', 'eva', 'a1', 100000), ('ap2', 'eva', 'a2', 50000), ('ap3', 'eva', 'a3', 20000);
insert into cards (id, code, event_id, contact_id, headcount, checked_in) values ('ACARD1', 'ACARD1', 'eva', 'a1', 2, 0);

-- ======================================================== guest card
set role anon;
select tests.login(null);
select tests.is($q$select count(*) from open_card('ACARD1')$q$, 1, 'guest opens a card');
select tests.is($q$select count(*) from open_card('NOPE')$q$, 0, 'unknown code opens nothing');
select tests.is($q$select rsvp('ACARD1', 'maybe')::int$q$, 1, 'guest can answer maybe');
reset role;
select tests.is($q$select open_count from cards where id = 'ACARD1'$q$, 1, 'opening is counted');
select tests.is($q$select (opened_at is not null and rsvp_at is not null and rsvp = 'maybe')::int from cards where id = 'ACARD1'$q$, 1, 'opened and answered times kept');
update cards set checked_in = 1 where id = 'ACARD1';
select tests.is($q$select (arrived_at is not null)::int from cards where id = 'ACARD1'$q$, 1, 'first arrival time set');
update cards set checked_in = 0 where id = 'ACARD1';
select tests.is($q$select (arrived_at is null)::int from cards where id = 'ACARD1'$q$, 1, 'arrival cleared when every scan is taken back');

-- ======================================================== settings (committee only)
set role authenticated;
select tests.login(:host);
select tests.ok($q$insert into auto_messages (id, event_id, ack_enabled, ack_body, reminder_mode, reminder_body, reminder_hour, summary_enabled, summary_phone, summary_hour)
  values ('eva', 'eva', true, 'Asante {name}, tumepokea {amount}. Salio {balance}.', 'weekly', 'Kumbusho {name}: salio {balance}', 10, true, '+255712999999', 20)$q$, 'committee turns automatic messages on');
select tests.refused($q$update auto_messages set summary_phone = '0712' where id = 'eva'$q$, 'summary needs a full phone number');
select tests.login(:nosy);
select tests.is($q$select count(*) from auto_messages$q$, 0, 'outsider sees no settings');
select tests.refused($q$select send_summary_now('eva')$q$, 'outsider cannot send the summary');
select tests.refused($q$select private.run_auto_messages()$q$, 'only the job runs the schedule');

-- ======================================================== acknowledgement on a matched payment
reset role;
select tests.login(null);
insert into payments (id, event_id, pledge_id, amount, status) values ('apay1', 'eva', 'ap1', 60000, 'review');
select tests.is($q$select count(*) from messages where event_id = 'eva'$q$, 0, 'no thank-you while still in review');
update payments set status = 'matched' where id = 'apay1';
select tests.is($q$select (body = 'Asante Asha, tumepokea TZS 60,000. Salio TZS 40,000. STOP kujiondoa')::int from messages where dedupe_key = 'ack:apay1'$q$, 1, 'acknowledgement queued with the amount and balance');
update payments set status = 'review' where id = 'apay1';
update payments set status = 'matched' where id = 'apay1';
select tests.is($q$select count(*) from messages where dedupe_key = 'ack:apay1'$q$, 1, 'one acknowledgement per payment');
insert into payments (id, event_id, contact_id, amount, status) values ('apay2', 'eva', 'a2', 50000, 'matched');
insert into payments (id, event_id, contact_id, amount, status) values ('apay3', 'eva', 'a3', 1000, 'matched');
select tests.is($q$select count(*) from messages where dedupe_key = 'ack:apay3'$q$, 0, 'opted-out contacts get nothing');
update events set sms_credits = 0 where id = 'eva';
insert into payments (id, event_id, contact_id, amount, status) values ('apay4', 'eva', 'a2', 100, 'matched');
select tests.is($q$select count(*) from payments where id = 'apay4'$q$, 1, 'payment still recorded with no credits');
select tests.is($q$select (last_note like 'Acknowledgement not sent%')::int from auto_messages where id = 'eva'$q$, 1, 'and the reason is noted');
update events set sms_credits = 10 where id = 'eva';

-- ======================================================== reminders and summary
-- 09:00 Tanzania (06:00 UTC): too early for either.
select tests.is($q$select private.run_auto_messages('2027-04-10 06:00:00+00')$q$, 0, 'nothing before the set hour');
-- 10:00 Tanzania: reminder to Asha only (Baraka paid, Chiku opted out).
select tests.is($q$select private.run_auto_messages('2027-04-10 07:00:00+00')$q$, 1, 'reminders due at 10:00');
select tests.is($q$select count(*) from messages where event_id = 'eva' and kind = 'reminder'$q$, 1, 'one person still owes');
select tests.is($q$select (body = 'Kumbusho Asha: salio TZS 40,000 STOP kujiondoa')::int from messages where kind = 'reminder' and event_id = 'eva'$q$, 1, 'reminder text');
select tests.is($q$select private.run_auto_messages('2027-04-12 07:00:00+00')$q$, 0, 'weekly: not again two days later');
select tests.is($q$select private.run_auto_messages('2027-04-17 07:00:00+00')$q$, 1, 'weekly: again a week later');
-- 20:00 Tanzania: the summary goes to the chosen phone.
select tests.is($q$select private.run_auto_messages('2027-04-17 17:00:00+00')$q$, 1, 'summary due at 20:00');
select tests.is($q$select count(*) from messages where event_id = 'eva' and kind = 'summary' and to_phone = '+255712999999'$q$, 1, 'summary sent to the chosen phone');
select tests.is($q$select private.run_auto_messages('2027-04-17 18:00:00+00')$q$, 0, 'one summary a day');
select tests.is($q$select (body like 'Harusi ya Neema, 17 Apr 2027.%Jumla: TZS 111,100 kati ya ahadi TZS 170,000%')::int from messages where kind = 'summary' and event_id = 'eva'$q$, 1, 'summary text');
-- After the event day, no more reminders.
select tests.is($q$select count(*)::int from (select private.run_auto_messages('2027-05-02 07:00:00+00')) x$q$, 1, 'run after the event');
select tests.is($q$select count(*) from messages where event_id = 'eva' and kind = 'reminder'$q$, 2, 'no reminders after the event');

-- The summary job hands the chosen phone to the sender.
grant usage on schema tests to service_role;
set role service_role;
select tests.is($q$select count(*) from claim_messages(array['sms'], 100) where phone = '+255712999999' and not opted_out$q$, 1, 'sender gets the summary phone');
reset role;

-- Test summary from Settings.
set role authenticated;
select tests.login(:host);
select tests.is($q$select (send_summary_now('eva') like 'Harusi ya Neema%')::int$q$, 1, 'committee sends a test summary');
reset role;

\echo tracking_auto_messages.test.sql: all checks passed
