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

## Live setup

| Piece | Where |
| --- | --- |
| Web app | Cloudflare Pages project `pledges`: https://pledges-8xs.pages.dev (every push to `main` deploys) |
| Firebase | Project `pledges-c87df` (account mifumoupdates@gmail.com), web app "Pledges Web" |
| Sign-in | Firebase Authentication, Email/Password, email must be verified |
| Database | Cloud Firestore, `(default)`, africa-south1 (Johannesburg), rules from `firestore.rules` |
| Config | `VITE_*` variables in Cloudflare Pages settings; locally in `web/.env` (not committed) |

The Firebase web config is public by design; access is controlled by `firestore.rules`.

Super admins are listed by email in `firestore.rules` and `web/src/auth/admins.ts` (keep both in step). The account must have a verified email.

Guest card links work without a server: a card's document id is its unguessable code, so the guest page can open that one card, and the rules allow a guest to change only the RSVP.

Committee invites work without a server: an invite is a `members` document keyed `<eventId>_<email>`; when that person signs in with the same verified email, the app adds them to the event.

## Still to do

- Deploy `server/` to Cloud Run: step-by-step in [server/README.md](server/README.md) (Blaze plan, secrets, deploy, scheduler, `VITE_API_URL`, 2FA, keys). Until then, messages queue in the outbox and integration keys cannot be saved.
- SMS goes through Beem Africa with sender name "Mdala" (register it in Beem). WhatsApp provider still to be chosen.
- Custom domain on Cloudflare Pages, then add it to Firebase Auth authorized domains
- Phase 2: Android companion app, venue check-in scanner, committee meetings, thank-you automation
