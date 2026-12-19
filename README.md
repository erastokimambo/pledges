# Pledges (Michango)

Pledges, payments, invitation cards and budgets for weddings and events in Tanzania.

- `web/` React + Material UI app (Vite, TypeScript)
- `server/` API for Google Cloud Run: encrypted integration keys behind 2FA, guest card links, committee invites, message sending job
- `web/android/` Android app: the same web app packaged with Capacitor, see `web/ANDROID.md`
- `mcp/` MCP server so AI assistants can manage events as the signed-in user (local or hosted on Cloud Run), see `mcp/README.md`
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
| Sign-in | Firebase Authentication: mobile number + 6-digit text code (needs `server/`), or Email/Password with a verified email |
| Database | Cloud Firestore, `(default)`, africa-south1 (Johannesburg), rules from `firestore.rules` |
| Config | `VITE_*` variables in Cloudflare Pages settings; locally in `web/.env` (not committed) |

The Firebase web config is public by design; access is controlled by `firestore.rules`.

Super admins are listed by email in `firestore.rules` and `web/src/auth/admins.ts` (keep both in step). The account must have a verified email.

Guest card links work without a server: a card's document id is its unguessable code, so the guest page can open that one card, and the rules allow a guest to change only the RSVP.

Committee invites work without a server: an invite is a `members` document keyed `<eventId>_<email>`; when that person signs in with the same verified email, the app adds them to the event.

## Sign-in by text code

Ported from The Table, with code autofill from Mifumo. The sign-in page has **Phone** and **Email** tabs; Phone shows only when `VITE_API_URL` is set.

1. The visitor types a Tanzanian mobile; `server/` (`POST /auth/otp/send`) texts a 6-digit code through the SMS keys set on the super admin page (Beem Africa).
2. Only a keyed hash of the code is kept (`otpCodes` in Firestore, closed to the web app). It lasts 10 minutes and allows 5 wrong tries; one send a minute and five an hour per number, plus limits per visitor.
3. `POST /auth/otp/verify` checks it and returns a Firebase custom token for the account holding that number (created the first time, then the app asks for a name).
4. The text ends with `@<site> #123456`, so iPhone and Android offer the code above the keyboard, and Android Chrome can fill it in by itself.

`firestore.rules` treats a proved phone number like a verified email. Super admins and committee invites stay email-based. On Cloud Run, the service account needs the **Service Account Token Creator** role to make custom tokens, and `OTP_SECRET` (or `MASTER_KEY`) must be set.

## Still to do

- Deploy `server/` to Cloud Run: step-by-step in [server/README.md](server/README.md) (Blaze plan, secrets, deploy, scheduler, `VITE_API_URL`, 2FA, keys). Until then, messages queue in the outbox and integration keys cannot be saved.
- SMS goes through Beem Africa with sender name "Velaro Events" (register it in Beem). WhatsApp provider still to be chosen.
- Custom domain on Cloudflare Pages, then add it to Firebase Auth authorized domains
- Phase 2: Android companion app, venue check-in scanner, committee meetings, thank-you automation
