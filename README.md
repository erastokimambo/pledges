# Pledges (Michango)

Pledges, payments, invitation cards and budgets for weddings and events in Tanzania.

- `web/` React + Material UI app (Vite, TypeScript)
- `server/` API for Google Cloud Run: encrypted integration keys behind 2FA, guest card links, committee invites, message sending job
- `firestore.rules` security rules: each event's data is visible only to its committee

## Run locally

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm test           # parsing, matching and import tests
```

With no `.env`, the app runs on demo data kept in the browser. Copy `web/.env.example` to `web/.env` and fill in the Firebase web app config to use Firestore.

## What is built (phase 1)

| Area | Status |
| --- | --- |
| Events, linked to an owner and committee | Done |
| Contacts: add, import CSV/vCard with column matching, preview, duplicate check by +255 number, undo import, export CSV/vCard, pick from phone (Android Chrome) | Done |
| Pledges with status (pledged, part paid, paid, overpaid) and live totals | Done |
| Payments: manual, cash, paste mobile money SMS (M-Pesa, Mixx, Airtel, HaloPesa), smart matching by phone → name → amount, review queue, duplicate reference check | Done |
| Budget: items, vendors, deposits, balances, due dates, import/export | Done |
| Cards: single/double/family with headcount, QR code, short link, guest page with RSVP, WhatsApp share | Done |
| Messages: templates (Swahili/English), audiences, prepaid credit counting, outbox | Done (sending runs in `server/` once keys are set) |
| Reports: CSV downloads, audit log | Done |
| Committee roles and invites | Done |
| Super admin: integration keys (encrypted, 2FA), credits, close/reopen events | Done |
| Swahili/English switch | Done (Swahili wording to be reviewed) |

## Architecture rule

All data access goes through `web/src/data/repo.ts` (`DataStore`). Firestore and the demo store both implement it, and every collection is flat with an `eventId`, so moving to Cloud SQL PostgreSQL later means one new `DataStore` implementation and a migration script.

## Still to do

- Register the Firebase web app, enable Email/Password sign-in, create Firestore, deploy rules (`firebase deploy --only firestore`)
- Deploy `server/` to Cloud Run with `MASTER_KEY`, `JOB_SECRET`, `ALLOWED_ORIGINS`; schedule `/jobs/send-messages`
- Point the guest card page at `/public/cards/:code` in Firestore mode
- Deploy `web/` to Cloudflare Pages (build `npm run build`, output `dist`, root `web`, SPA fallback)
- Phase 2: Android companion app, venue check-in scanner, committee meetings, thank-you automation
