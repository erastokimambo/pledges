# Pledges MCP server

Lets an AI assistant (Claude, or any app that speaks the [Model Context Protocol](https://modelcontextprotocol.io)) manage Pledges (Michango) for you: contacts, pledges, payments, budget, invitation cards, messages and reports. Super admins also get credits, close/reopen and integration key tools.

It runs two ways, with the same tools:

| | Local (`dist/index.js`) | Hosted (`dist/http.js`, any Node host) |
| --- | --- | --- |
| Who it's for | You, on your own computer | Committees and admins, from Claude or any MCP app, nothing to install |
| How you sign in | Your Pledges email and password, in the app's MCP config (email accounts only) | A "Sign in to Pledges" page (OAuth 2.1 with PKCE): mobile number and texted code, or email and password |
| Needs | Node 20+ | A Node host (Cloud Run, Fly.io, Render...) and the Supabase service role key for its own state table |

## Security: it acts as you

The server never uses admin credentials for event data. It signs in to Supabase **as the person using it** (with `supabase-js` and the public anon key, the same way the web app does), so every read and write is checked by the database's Row-Level Security (`supabase/migrations`):

- A committee member only sees and changes events they are on (`events.member_ids`).
- Closed events are read-only for the committee; only super admins add credits or close/reopen.
- Super admins are the confirmed emails in `private.is_super_admin()` and `web/src/auth/admins.ts`. Admin tools are not even listed for anyone else.
- The account must be confirmed, as in the web app: a confirmed email, or a phone number proved with a texted code.

The tools also check these rules themselves first, so you get a clear message instead of a bare "permission denied". Every change is written to the event's audit log with an `mcp:` prefix.

In hosted mode, people sign in on our own page with a mobile number and texted code (Supabase Auth, texted through Beem by the `send-sms` Edge Function) or email and password. The session that sign-in creates is kept in the `mcp_oauth` table and refreshed by `supabase-js`; every tool call uses it. The service role key is used for two things only: that table (OAuth state and sessions, closed to every client) and checking that an account is still active. Integration keys stay in the `admin` Edge Function behind 2FA; the admin key tools call it with your access token and authenticator code.

## Tools

Most tools take an `eventId` (get it from `list_events`). Amounts are whole Tanzanian shillings. Phones are stored as `+255XXXXXXXXX`.

### Committee (your own events)

| Tool | What it does |
| --- | --- |
| `whoami` | Who you are signed in as, and whether you have admin tools |
| `list_events`, `get_event` | Your events; one event with money totals and counts |
| `create_event`, `update_event` | New event with you as owner; change name, type, date, venue |
| `list_contacts`, `add_contacts`, `update_contact`, `remove_contact` | Contacts. `add_contacts` takes up to 500 at once, normalises numbers, skips duplicates, and can add a pledge for each |
| `list_pledges`, `add_pledge`, `update_pledge`, `remove_pledge` | Pledges with paid, balance and status (pledged, part_paid, paid, overpaid) |
| `list_payments`, `record_payment`, `update_payment`, `remove_payment` | Payments. `update_payment` with a `contactId` confirms a payment that was in review. A repeated reference is refused |
| `import_payment_sms` | Paste M-Pesa, Mixx by Yas, Airtel Money, HaloPesa or bank messages; matches by phone, then name, then amount. `dryRun` previews |
| `list_budget`, `add_budget_item`, `update_budget_item`, `remove_budget_item` | Budget items, vendors, deposits and balances |
| `list_cards`, `create_cards`, `update_card`, `remove_card` | Invitation cards with guest links, RSVP and check-ins |
| `list_committee`, `invite_member`, `remove_member` | Committee and invites (the owner can't be removed) |
| `list_messages`, `queue_messages` | Outbox; queue SMS/WhatsApp from the Swahili/English templates or your own text. One credit per message. `dryRun` previews |
| `event_report`, `audit_log` | Money summary, top balances, RSVPs; who did what |

### Super admin

| Tool | What it does |
| --- | --- |
| `admin_list_all_events` | Every event with status, committee size and credits |
| `admin_add_credits` | Add SMS/WhatsApp credits to an event, with a note for the audit log |
| `admin_set_event_status` | Close (read-only) or reopen an event |
| `admin_list_integrations` | Which integration keys are set (masked) |
| `admin_set_integration_key` | Save keys through the `admin` Edge Function with a 2FA code. Keys pass through the chat, so the web Admin page is still the better place |

## Local use

```bash
cd mcp
npm ci
npm run build
```

Add it to your MCP app. For Claude Desktop, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "pledges": {
      "command": "node",
      "args": ["/Users/you/development/pledges/mcp/dist/index.js"],
      "env": {
        "PLEDGES_EMAIL": "you@example.com",
        "PLEDGES_PASSWORD": "your Pledges password",
        "SUPABASE_URL": "https://zxxhsiklfjsgodenpgqu.supabase.co",
        "SUPABASE_ANON_KEY": "same as VITE_SUPABASE_ANON_KEY in web/.env"
      }
    }
  }
}
```

People who sign in to Pledges with a mobile number and texted code have no password, so they use the hosted server instead.

Optional: `PLEDGES_APP_URL` (default `https://pledges-8xs.pages.dev`, used for card links) and `PLEDGES_SHORT_URL` (short domain such as `michango.co.tz` for card links inside SMS/WhatsApp texts). The Supabase values are public by design; your password is not, so keep that config file to yourself.

## Hosted

Any host that runs a Node container works (`Dockerfile` here). Environment:

| Variable | Value |
| --- | --- |
| `PUBLIC_URL` | this service's https address (or custom domain) |
| `MCP_TOKEN_SECRET` | `openssl rand -base64 48`; keep it secret |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | as for local use |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project settings → API. Only for the `mcp_oauth` table and account checks |
| `PLEDGES_APP_URL` | optional, as above |

From `mcp/`: `npm ci && npm run build`, then deploy the container. For example on Cloud Run:
`gcloud run deploy pledges-mcp --source . --allow-unauthenticated --set-env-vars ...` (`--allow-unauthenticated` is right: the service does its own OAuth sign-in).

The `mcp_oauth` table comes from `supabase/migrations/20261212050000_mcp_oauth.sql`.

Then connect: in Claude, Settings → Connectors → Add custom connector, URL `https://<this-service-url>/mcp`. Each person signs in with their own Pledges account and sees only their own events.

Tokens: access tokens last 1 hour, refresh tokens 30 days and rotate on use. A disabled or unconfirmed account can't refresh.

## Development

```bash
npm test          # tools, scoping, sign-in flow
npm run typecheck
npm run build     # dist/index.js (local) and dist/http.js (hosted)
```

The server reuses the web app's code: the `DataStore` and its Supabase implementation (`web/src/data/supabase.ts`), the sign-in error codes (`web/src/auth/errors.ts`), and the money, matching, SMS parsing, phone and message template code (`web/src/domain`). `build.mjs` bundles those files in; npm packages load from `mcp/node_modules`.

Layout: `src/tools/*` (one file per area), `src/context.ts` (scoping checks, audit), `src/server.ts` (registers tools by tier), `src/stdio.ts` (local), `src/http.ts` + `src/app.ts` + `src/oauth.ts` + `src/sessions.ts` (hosted).
