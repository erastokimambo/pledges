-- Message credits, queueing and the send job's claim/finish functions.
-- Runs after rls.test.sql (same database, its tests.* helpers and users).

reset role;
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;
-- Messages left queued by rls.test.sql are not part of these checks.
update messages set status = 'sent';
-- Supabase gives the service role full table access; the stub does not.
grant all on all tables in schema public to service_role;
\set owner  '''70000000-0000-0000-0000-000000000007'''
\set other  '''80000000-0000-0000-0000-000000000008'''
insert into auth.users (id, email, email_confirmed_at) values
  (:owner, 'owner7@example.com', now()), (:other, 'other8@example.com', now());
insert into events (id, name, owner_id, member_ids, sms_credits, whatsapp_credits)
  values ('evm', 'Harusi ya Juma', :owner, array[:owner]::uuid[], 5, 2);
insert into contacts (id, event_id, name, phone, opted_out) values
  ('k1', 'evm', 'Asha', '0712000001', null),
  ('k2', 'evm', 'Baraka', '0712000002', null),
  ('k3', 'evm', 'Chausiku', '', null),
  ('k4', 'evm', 'Daudi', '0712000004', true);

-- ======================================================== credit counting
select tests.is($q$select private.message_credits('sms', repeat('a', 160))$q$, 1, '160 plain characters = 1 SMS');
select tests.is($q$select private.message_credits('sms', repeat('a', 161))$q$, 2, '161 plain characters = 2 SMS');
select tests.is($q$select private.message_credits('sms', repeat('a', 306))$q$, 2, '306 plain characters = 2 SMS');
select tests.is($q$select private.message_credits('sms', repeat('a', 307))$q$, 3, '307 plain characters = 3 SMS');
select tests.is($q$select private.message_credits('sms', repeat('{', 80))$q$, 1, 'extension characters count twice (80 x 2 = 160)');
select tests.is($q$select private.message_credits('sms', repeat('{', 81))$q$, 2, 'extension characters count twice (81 x 2 = 162)');
select tests.is($q$select private.message_credits('sms', 'Karibu 🎉')$q$, 1, 'short Unicode message = 1 SMS');
select tests.is($q$select private.message_credits('sms', repeat('ł', 134))$q$, 2, 'Unicode: 67 characters per part (134 = 2)');
select tests.is($q$select private.message_credits('sms', repeat('ł', 133) || '🎉')$q$, 3, 'an emoji counts as 2 (133 + 2 = 135 = 3 parts)');
select tests.is($q$select private.message_credits('whatsapp', repeat('a', 2000))$q$, 1, 'WhatsApp is one credit per message');

-- ======================================================== queueing
set role authenticated;
select tests.login(:other);
select tests.refused($q$select queue_messages('evm', 'sms', 'reminder', '[{"contact_id": "k1", "body": "x"}]')$q$, 'outsider cannot queue');
select tests.refused($q$select private.enqueue_messages('evm', 'sms', 'reminder', '[{"contact_id": "k1", "body": "x"}]')$q$, 'enqueue_messages is not callable by users');
select tests.refused($q$select claim_messages(array['sms'], 10)$q$, 'users cannot claim messages');
select tests.refused($q$select finish_message('x', true)$q$, 'users cannot finish messages');

select tests.login(:owner);
select tests.refused($q$select queue_messages('evm', 'sms', 'reminder', '[{"contact_id": "k1", "body": "x"}, {"contact_id": "k2", "body": "x"}, {"contact_id": "k3", "body": "x"}, {"contact_id": "k4", "body": "x"}, {"contact_id": "k1", "body": "x"}, {"contact_id": "k2", "body": "x"}]')$q$, 'cannot queue more than the credits left');
select tests.is($q$select count(*) from messages where event_id = 'evm'$q$, 0, 'a refused batch queues nothing');
select tests.is($q$select sms_credits from events where id = 'evm'$q$, 5, 'a refused batch spends nothing');

select tests.is($q$select queue_messages('evm', 'sms', 'reminder', '[{"id": "q1", "contact_id": "k1", "body": "Habari Asha"}, {"id": "q2", "contact_id": "k2", "body": "Habari Baraka"}, {"id": "q3", "contact_id": "k3", "body": "Habari"}, {"id": "q4", "contact_id": "k4", "body": "Habari"}]')$q$, 4, 'committee queues 4 SMS');
select tests.is($q$select sms_credits from events where id = 'evm'$q$, 1, '4 SMS credits spent');
select tests.is($q$select queue_messages('evm', 'whatsapp', 'card', '[{"id": "w1", "contact_id": "k1", "body": "Kadi yako"}]')$q$, 1, 'committee queues 1 WhatsApp');
select tests.is($q$select count(*) from audit where event_id = 'evm' and action = 'queue_messages'$q$, 2, 'queueing is audited');
select tests.refused($q$select queue_messages('evm', 'sms', 'reminder', '[{"contact_id": "k1", "body": ""}]')$q$, 'a message needs a body');
select tests.refused($q$select queue_messages('evm', 'fax', 'reminder', '[{"contact_id": "k1", "body": "x"}]')$q$, 'unknown channel');

-- ======================================================== dedupe (server-side jobs)
reset role;
select tests.is($q$select private.enqueue_messages('evm', 'whatsapp', 'thank_you', '[{"contact_id": "k2", "body": "Asante", "dedupe_key": "thanks:k2"}, {"contact_id": "k2", "body": "Asante", "dedupe_key": "thanks:k2"}]')$q$, 1, 'same dedupe_key twice in one batch is queued once');
select tests.is($q$select private.enqueue_messages('evm', 'whatsapp', 'thank_you', '[{"contact_id": "k2", "body": "Asante", "dedupe_key": "thanks:k2"}]')$q$, 0, 'an already-queued dedupe_key is skipped and costs nothing');
select tests.is($q$select whatsapp_credits from events where id = 'evm'$q$, 0, 'WhatsApp credits: 2 - 1 - 1');

-- ======================================================== send job
select tests.login(null);  -- the service role's token has no user
set role service_role;
select tests.is($q$select count(*) from claim_messages(array['sms'], 2)$q$, 2, 'job claims up to the limit');
select tests.is($q$select count(*) from messages where status = 'sending'$q$, 2, 'claimed messages are marked sending');
select tests.is($q$select count(*) from claim_messages(array['sms'], 10)$q$, 2, 'next run claims only the rest');
select tests.is($q$select count(*) from claim_messages(array['sms'], 10)$q$, 0, 'nothing left to claim');
select tests.is($q$select count(*) from messages where channel = 'whatsapp' and status = 'queued'$q$, 2, 'a channel that is not ready stays queued');

select tests.ok($q$select finish_message('q1', true, null, 'beem-123')$q$, 'job marks a message sent');
select tests.ok($q$select finish_message('q3', false, 'contact has no phone number')$q$, 'job marks a message failed');
select tests.is($q$select count(*) from messages where id = 'q1' and status = 'sent' and sent_at is not null and provider_ref = 'beem-123'$q$, 1, 'sent message recorded');
select tests.is($q$select sms_credits from events where id = 'evm'$q$, 2, 'a failed message gives its credit back');
select tests.ok($q$select finish_message('q3', false, 'again')$q$, 'finishing twice is harmless');
select tests.is($q$select sms_credits from events where id = 'evm'$q$, 2, 'no double refund');
select tests.ok($q$select finish_message('q1', false, 'late')$q$, 'a sent message cannot be failed later');
select tests.is($q$select count(*) from messages where id = 'q1' and status = 'sent'$q$, 1, 'sent stays sent');

-- A run that crashed leaves messages in 'sending'; after 15 minutes the next run fails and refunds them.
reset role;
update messages set claimed_at = now() - interval '20 minutes' where id = 'q2';
set role service_role;
select tests.is($q$select count(*) from claim_messages(array['sms'], 10)$q$, 0, 'stuck message is not re-sent');
select tests.is($q$select count(*) from messages where id = 'q2' and status = 'failed'$q$, 1, 'stuck message is failed');
select tests.is($q$select sms_credits from events where id = 'evm'$q$, 3, 'stuck message is refunded');

reset role;
\echo 'send_messages.test.sql: all checks passed'
