-- Platform roles (Super admin → Users & roles): owners stay super admin; super_admin / support / finance from
-- public.platform_roles; support reads everything but changes nothing; finance decides payments.
-- Runs after rls.test.sql (same database, its tests.* helpers and users).

reset role;
\set admin '''e0000000-0000-0000-0000-00000000000e'''
\set sup   '''5a000000-0000-0000-0000-0000000000a1'''
\set fin   '''5a000000-0000-0000-0000-0000000000a2'''
\set sa    '''5a000000-0000-0000-0000-0000000000a3'''
\set nobody '''5a000000-0000-0000-0000-0000000000a4'''
\set unconf '''5a000000-0000-0000-0000-0000000000a5'''
\set host  '''5a000000-0000-0000-0000-0000000000a6'''
update auth.users set email_confirmed_at = now() where id = :admin;
insert into auth.users (id, email, phone, email_confirmed_at, phone_confirmed_at, raw_user_meta_data) values
  (:sup,    'support@example.com', null, now(), null, '{"first_name": "Sara", "last_name": "Support"}'),
  (:fin,    'finance@example.com', null, now(), null, '{"name": "Fina Money"}'),
  (:sa,     null, '255700000003', null, now(), '{}'),
  (:nobody, 'nobody@example.com', null, now(), null, '{}'),
  (:unconf, 'unconf@example.com', null, null, null, '{}'),
  (:host,   'host@example.com', null, now(), null, '{}');
insert into public.platform_roles (user_id, roles) values
  (:sup, '{support}'), (:fin, '{finance}'), (:sa, '{super_admin}'), (:unconf, '{super_admin}');
insert into public.events (id, name, owner_id, member_ids) values ('pr1', 'Harusi ya Roles', :host, array[:host]::uuid[]);
insert into public.orders (id, event_id, kind, sms, amount, reference, requested_by) values
  ('ord-pr1', 'pr1', 'sms', 100, 10000, 'REF000001', :host),
  ('ord-pr2', 'pr1', 'sms', 100, 10000, 'REF000002', :host);

set role authenticated;

-- owner
select tests.login(:admin);
select tests.is($q$select count(*) from (select unnest(public.my_platform_roles()) r) x where r in ('owner', 'super_admin')$q$, 2, 'owner is owner + super admin');
select tests.is($q$select count(*) from public.admin_users() where id = 'e0000000-0000-0000-0000-00000000000e' and owner$q$, 1, 'owner listed as owner');
select tests.is($q$select count(*) from public.admin_users() where name = 'Sara Support'$q$, 1, 'first + last name shown');
select tests.refused($q$insert into public.platform_roles (user_id, roles) values ('5a000000-0000-0000-0000-0000000000a4', '{support}')$q$, 'roles are not written from the browser');

-- super_admin by role (phone account)
select tests.login(:sa);
select tests.is($q$select count(*) from events where id = 'pr1'$q$, 1, 'role super admin reads every event');
select tests.ok($q$update events set name = 'Harusi (edited by admin)' where id = 'pr1'$q$, 'role super admin edits');
select tests.is($q$select count(*) from public.admin_users() where email = 'host@example.com'$q$, 1, 'role super admin lists users');

-- unconfirmed account with a role gets nothing
select tests.login(:unconf);
select tests.is($q$select count(*) from events where id = 'pr1'$q$, 0, 'unconfirmed account: role ignored');
select tests.is($q$select cardinality(public.my_platform_roles())$q$, 0, 'unconfirmed account has no roles');

-- support: read all, change nothing, no payments
select tests.login(:sup);
select tests.is($q$select count(*) from events where id = 'pr1'$q$, 1, 'support reads every event');
select tests.is($q$select count(*) from orders where event_id = 'pr1'$q$, 2, 'support reads orders');
select tests.ok($q$select * from public.admin_users()$q$, 'support lists users');
select tests.is($q$with u as (update events set name = 'support edit' where id = 'pr1' returning 1) select count(*) from u$q$, 0, 'support cannot edit events');
select tests.refused($q$select public.confirm_order('ord-pr1')$q$, 'support cannot confirm payments');

-- finance: orders + events, no other data, no user list
select tests.login(:fin);
select tests.is($q$select count(*) from events where id = 'pr1'$q$, 1, 'finance sees events');
select tests.is($q$select count(*) from orders where event_id = 'pr1'$q$, 2, 'finance sees orders');
select tests.is($q$select count(*) from contacts where event_id = 'pr1'$q$, 0, 'finance does not read contacts');
select tests.refused($q$select * from public.admin_users()$q$, 'finance cannot list users');
select tests.ok($q$select public.confirm_order('ord-pr1')$q$, 'finance confirms a payment');
select tests.ok($q$select public.reject_order('ord-pr2')$q$, 'finance rejects a payment');
select tests.is($q$with u as (update events set name = 'finance edit' where id = 'pr1' returning 1) select count(*) from u$q$, 0, 'finance cannot edit events');

-- nobody
select tests.login(:nobody);
select tests.is($q$select count(*) from events where id = 'pr1'$q$, 0, 'normal user sees only own events');
select tests.refused($q$select * from public.admin_users()$q$, 'normal user cannot list users');
select tests.is($q$select cardinality(public.my_platform_roles())$q$, 0, 'normal user has no roles');

reset role;
\echo 'platform_roles.test.sql: all checks passed'
