-- State for the hosted MCP server (mcp/): OAuth clients, pending sign-ins, codes, refresh tokens,
-- and each person's own Supabase session (so it can act as them). Service role only.
create table public.mcp_oauth (
  kind text not null,
  id text not null,
  value jsonb not null,
  expires_at timestamptz,
  primary key (kind, id)
);
create index mcp_oauth_expires_idx on public.mcp_oauth (expires_at) where expires_at is not null;

alter table public.mcp_oauth enable row level security;
revoke all on public.mcp_oauth from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.mcp_oauth to service_role;
  end if;
end $$;
