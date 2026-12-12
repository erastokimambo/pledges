-- New Supabase projects no longer give the API roles automatic rights on new tables, so the
-- service_role (server-side scripts: the Firebase data copy, scheduled jobs, Edge Functions) could
-- not read or write most tables. It bypasses RLS by design; give it full table rights here.
grant usage on schema public, private to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public, private to service_role;
-- Tables added by later migrations get the same rights.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
