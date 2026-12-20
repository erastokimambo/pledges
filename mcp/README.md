# Pledges MCP server

Lets an AI assistant (Claude, or any app that speaks the [Model Context Protocol](https://modelcontextprotocol.io)) manage Velaro Events for you: contacts, pledges, payments, budget, invitation cards, messages and reports. Super admins also get credits, close/reopen and integration key tools.

## Connect it (hosted, nothing to install)

The connector is live on the web app's own address and ships with every deploy of `main`:

**`https://pledges-8xs.pages.dev/mcp`** (moves with the custom domain when there is one)

- **Claude** (claude.ai, desktop, mobile): Settings → Connectors → Add custom connector → name `Velaro Events`, URL above. Then **Connect**: a "Sign in to connect" page in the Velaro Events colours opens; sign in with your mobile number and the texted code (or "Use email instead").
- **Claude Code**: `claude mcp add --transport http michango https://pledges-8xs.pages.dev/mcp`, then `/mcp` → Authenticate.
- **ChatGPT, Cursor, VS Code** and other apps with remote MCP + OAuth: add the same URL.

Each person signs in with their own Velaro Events account and sees only their own events. Apps that show server branding get the name **Velaro Events**, the Progress-ring logo (`/brand/mark-ink.svg`, `/icons/icon-512.png`) and the site link.

It also runs locally, with the same tools:

| | Hosted (Cloudflare, `src/worker.ts`) | Local (`dist/index.js`) |
| --- | --- | --- |
| Who it's for | Committees and admins, from Claude or any MCP app | You, on your own computer |
| How you sign in | OAuth 2.1 + PKCE on our own page: mobile number and texted code, or email and password | Your email and password in the app's MCP config (email accounts only) |
| Needs | Nothing: part of the Pages deploy | Node 20+ |

## Security: it acts as you

The server never uses admin credentials for event data. It signs in to Supabase **as the person using it** (with `supabase-js` and the public anon key, the same way the web app does), so every read and write is checked by the database's Row-Level Security (`supabase/migrations`):

- A committee member only sees and changes events they are on (`events.member_ids`).
- Closed events are read-only for the committee; only super admins add credits or close/reopen.
- Super admins are the confirmed emails in `private.is_super_admin()` and `web/src/auth/admins.ts`. Admin tools are not even listed for anyone else.
- The account must be confirmed, as in the web app: a confirmed email, or a phone number proved with a texted code.

The tools also check these rules themselves first, so you get a clear message instead of a bare "permission denied". Every change is written to the event's audit log with an `mcp:` prefix.

In hosted mode, people sign in on our own page with a mobile number and texted code (Supabase Auth, texted by the `send-sms` hook through the SMS provider chosen on the Super admin page) or email and password. The page names the app asking and where access will go, and has a Cancel button. The Supabase session that sign-in creates travels, encrypted, inside the OAuth grant; every tool call sends that person's own access token, and no service role key is involved. Integration keys stay in the `admin` Edge Function behind 2FA; the admin key tools call it with your access token and authenticator code.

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

### Newer features

| Tool | What it does |
| --- | --- |
| `list_money_in`, `record_money_in`, `remove_money_in` | Money that is not a pledge, e.g. the hosts' own contribution |
| `pay_vendor`, `list_vendor_payments` | Payments to vendors against a budget line (from pledges or paid by the hosts directly) |
| `list_meetings`, `add_meeting`, `update_meeting`, `remove_meeting` | Committee meetings (vikao): agenda, minutes, attendance, action points, video link |
| `checkin_summary`, `check_in_guest` | Venue check-in (Mapokezi) by card code |
| `get_thank_yous`, `set_thank_yous`, `send_thank_yous_now` | Automatic thank-yous (Shukrani) |
| `get_billing`, `request_order` | Plan, limits, credits, usage by kind; record a Lipa-number payment for an upgrade or SMS bundle |

Budget tools also take vendor details (contact, phone, WhatsApp, location, email) and catering numbers (price per plate × guests, headcount date, what is included); `update_event` sets the theme (colours, dress code) and meeting video links; `invite_member` invites by mobile number first.

### Super admin

| Tool | What it does |
| --- | --- |
| `admin_list_all_events` | Every event with status, committee size and credits |
| `admin_add_credits` | Add SMS/WhatsApp credits to an event, with a note for the audit log |
| `admin_set_event_status` | Close (read-only) or reopen an event |
| `admin_list_integrations` | Which integration keys are set (masked) |
| `admin_list_orders`, `admin_decide_order`, `admin_set_plan` | Confirm or reject recorded payments; put an event on a plan |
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

## Hosted: how it is deployed

The Cloudflare Pages project `pledges` builds `web/` with `npm ci && npm run build`. On Pages (`CF_PAGES=1`) that build also runs `web/scripts/build-mcp-worker.mjs`, which installs `mcp/` and bundles `src/worker.ts` into `web/dist/_worker.js`, with `web/dist/_routes.json` so only `/mcp`, `/oauth/*` and `/.well-known/*` run it. Everything else stays static, exactly as before. Branch previews get their own connector at `https://<branch>.pledges-8xs.pages.dev/mcp`.

Pages project settings it relies on (set 12 Dec 2026, both Production and Preview):

| Setting | Value |
| --- | --- |
| KV binding `OAUTH_KV` | `pledges-mcp-oauth` (production), `pledges-mcp-oauth-preview` (preview) |
| Compatibility flag | `nodejs_compat` |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | already there for the web build; the worker reads them at run time |

No secrets. [`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider) runs OAuth (dynamic client registration, PKCE, refresh-token rotation, RFC 9728 discovery). Tokens are random and stored only as hashes in KV; each grant's props (the person's Supabase session) are encrypted with the token itself. Our access tokens end before the Supabase token inside them (about 58 minutes); on refresh the worker refreshes the Supabase session too, and if that fails (account removed, signed out everywhere) the app is asked to connect again. The service role key is not used at all on Cloudflare.

Limits: KV's free tier allows 1,000 writes a day. A sign-in costs about 6 writes and each hourly refresh about 3, so the free tier covers roughly 15 to 20 people using it all day; the $5 Workers Paid plan lifts this to millions.

Test the whole flow in Node with `npm test` (`test/worker.test.ts`: register, sign in by code, tokens, `/mcp`, refresh, cancel). `npm run build:worker` bundles it to `dist/cloudflare/`.

### Other Node hosts

`dist/http.js` (Express, `Dockerfile`) still works on any Node host: set `PUBLIC_URL`, `MCP_TOKEN_SECRET`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (for its `mcp_oauth` table). Cloudflare is the one in use.

## Development

```bash
npm test          # tools, scoping, sign-in flow
npm run typecheck
npm run build     # dist/index.js (local) and dist/http.js (hosted)
```

The server reuses the web app's code: the `DataStore` and its Supabase implementation (`web/src/data/supabase.ts`), the sign-in error codes (`web/src/auth/errors.ts`), and the money, matching, SMS parsing, phone and message template code (`web/src/domain`). `build.mjs` bundles those files in; npm packages load from `mcp/node_modules`.

Layout: `src/tools/*` (one file per area), `src/context.ts` (scoping checks, audit), `src/server.ts` (registers tools by tier, name and icons), `src/stdio.ts` (local), `src/worker.ts` + `src/workerApp.ts` + `src/signinPage.ts` (Cloudflare), `src/http.ts` + `src/app.ts` + `src/oauth.ts` + `src/sessions.ts` (other Node hosts).
