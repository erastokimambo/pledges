# Pledges MCP server

Lets an AI assistant (Claude, or any app that speaks the [Model Context Protocol](https://modelcontextprotocol.io)) manage Pledges (Michango) for you: contacts, pledges, payments, budget, invitation cards, messages and reports. Super admins also get credits, close/reopen and integration key tools.

It runs two ways, with the same tools:

| | Local (`dist/index.js`) | Hosted (`dist/http.js`, Cloud Run) |
| --- | --- | --- |
| Who it's for | You, on your own computer | Committees and admins, from Claude or any MCP app, nothing to install |
| How you sign in | Your Pledges email and password, in the app's MCP config (email accounts only) | A "Sign in to Pledges" page (OAuth 2.1 with PKCE): mobile number and texted code, or email and password |
| Needs | Node 20+ | Firebase Blaze plan, a Cloud Run service |

## Security: it acts as you

The server never uses admin credentials for event data. It signs in to Firebase **as the person using it** (with the Firebase client SDK, the same one the web app uses), so every read and write is checked by `firestore.rules`:

- A committee member only sees and changes events they are on (`event.memberIds`).
- Closed events are read-only for the committee; only super admins add credits or close/reopen.
- Super admins are the verified emails in `firestore.rules` and `web/src/auth/admins.ts`. Admin tools are not even listed for anyone else.
- The account must be confirmed, as in the web app: a verified email, or a phone number proved with a texted code.

The tools also check these rules themselves first, so you get a clear message instead of a bare "permission denied". Every change is written to the event's audit log with an `mcp:` prefix.

In hosted mode, sign-in by texted code goes through the same `server/` endpoints as the web app (`/auth/otp/send` and `/auth/otp/verify`, Beem SMS); the custom token `server/` returns is exchanged and its ID token verified before we trust the user id. `firebase-admin` is used for three things only: to check an account during sign-in, to mint a Firebase custom token for that same user (which the client SDK then signs in with), and to keep OAuth state in the `mcpOAuth` collection, which the rules close to every client. Integration keys stay in `server/` behind 2FA; the admin key tools call that API with your ID token and authenticator code.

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
| `admin_set_integration_key` | Save keys through `server/` with a 2FA code. Keys pass through the chat, so the web Admin page is still the better place |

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
        "FIREBASE_API_KEY": "same as VITE_FIREBASE_API_KEY in web/.env",
        "FIREBASE_PROJECT_ID": "pledges-c87df"
      }
    }
  }
}
```

People who sign in to Pledges with a mobile number and texted code have no password, so they use the hosted server instead.

Optional: `FIREBASE_AUTH_DOMAIN`, `FIREBASE_APP_ID`, `PLEDGES_APP_URL` (default `https://pledges-8xs.pages.dev`, used for card links), `PLEDGES_API_URL` (the `server/` address, needed only for the integration key tools). The Firebase values are public by design; your password is not, so keep that config file to yourself.

## Hosted on Cloud Run

Needs the Firebase Blaze plan. From `mcp/`:

```bash
npm ci && npm run build

# One-time: a secret that signs access tokens
openssl rand -base64 48 | gcloud secrets create pledges-mcp-token-secret --data-file=-

gcloud run deploy pledges-mcp --source . --region africa-south1 --allow-unauthenticated \
  --set-secrets MCP_TOKEN_SECRET=pledges-mcp-token-secret:latest \
  --set-env-vars FIREBASE_API_KEY=...,FIREBASE_PROJECT_ID=pledges-c87df,PLEDGES_APP_URL=https://pledges-8xs.pages.dev,PLEDGES_API_URL=https://<server-url>,PUBLIC_URL=https://<this-service-url>
```

`PLEDGES_API_URL` turns on sign-in by texted code on the sign-in page (and the integration key tools). Without it the page offers email and password only.

Deploy once to learn the service URL, then deploy again with `PUBLIC_URL` set to it (or a custom domain). `--allow-unauthenticated` is right here: the service does its own OAuth sign-in.

One-time setup for the service account the service runs as:

- **Service Account Token Creator** on itself (`roles/iam.serviceAccountTokenCreator`), so it can mint custom tokens.
- **Firebase Authentication Viewer** and **Cloud Datastore User** (the default compute account already has these through Editor).
- Optional: a Firestore TTL policy on collection `mcpOAuth`, field `expiresAt`, to clean up old sign-ins.

Then connect: in Claude, Settings → Connectors → Add custom connector, URL `https://<this-service-url>/mcp`. Each person signs in with their own Pledges account and sees only their own events.

Tokens: access tokens last 1 hour, refresh tokens 30 days and rotate on use. A disabled or unconfirmed account can't refresh.

## Development

```bash
npm test          # tools, scoping, sign-in flow
npm run typecheck
npm run build     # dist/index.js (local) and dist/http.js (hosted)
```

The server reuses the web app's code: the `DataStore` and its Firestore implementation (`web/src/data`), and the money, matching, SMS parsing, phone and message template code (`web/src/domain`). `build.mjs` bundles those files in; npm packages load from `mcp/node_modules`.

Layout: `src/tools/*` (one file per area), `src/context.ts` (scoping checks, audit), `src/server.ts` (registers tools by tier), `src/stdio.ts` (local), `src/http.ts` + `src/app.ts` + `src/oauth.ts` + `src/sessions.ts` (hosted).
