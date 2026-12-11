-- The hosted MCP server's OAuth state and sessions are reachable only by the service role.
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;
set role authenticated;
select tests.login('a0000000-0000-0000-0000-00000000000a');
select tests.refused($q$select count(*) from mcp_oauth$q$, 'signed-in users cannot read MCP sessions');
reset role;
set role anon;
select tests.login(null);
select tests.refused($q$insert into mcp_oauth (kind, id, value) values ('x', 'y', '{}')$q$, 'guests cannot write MCP state');
reset role;
set role service_role;
select tests.ok($q$insert into mcp_oauth (kind, id, value) values ('sbsession', 'u', '"{}"')$q$, 'service role keeps MCP state');
reset role;
\echo 'rls_mcp.test.sql: all checks passed'
