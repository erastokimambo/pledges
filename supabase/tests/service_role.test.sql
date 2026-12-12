-- Server-side code (data copy script, jobs, Edge Functions) uses the service role, which must reach every table.
-- Plain statements (not tests.ok) so the check runs with the service role's own rights; any refusal stops the run.
set role service_role;
select count(*) from events;
select count(*) from members, contacts, pledges, payments, budget_items, cards, messages, audit, settings;
insert into settings (key, value) values ('svc-test', '{}') on conflict (key) do update set value = excluded.value;
delete from settings where key = 'svc-test';
reset role;
\echo 'service_role.test.sql: all checks passed'
