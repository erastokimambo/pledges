# Supabase backend

The database for Pledges: tables, Row-Level Security and the public functions the web app calls.
It replaces Firestore and `firestore.rules` (see the migration plan in the project thread).

- `migrations/` — applied in order. Never edit one that has been applied to the hosted project; add a new file.
- `tests/rls.test.sql` — every access rule, checked as real users (owner, committee, outsider, guest, super admin).
- `tests/run.sh` — runs the migrations and tests on any plain Postgres. CI runs it on every PR (`Database access tests`).

## Run the tests

```sh
# any Postgres 15+ you can create databases on
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres supabase/tests/run.sh
```

`tests/supabase_stub.sql` stands in for the bits of Supabase the migrations use (roles, `auth.users`,
`auth.uid()`). It is only for tests and must never be run on the hosted project.

## Apply to the hosted project

```sh
supabase link --project-ref zxxhsiklfjsgodenpgqu
supabase db push
```

(Or ask Claude with the Supabase MCP authenticated in `~/development/pledges`.)

## Access in short

| Who | Can |
|---|---|
| Anyone | read `settings` (public prices); open one card with `get_card(code)`; answer `rsvp(code, 'yes'/'no')` |
| Confirmed account (email or phone) | create an event they own, with no credits |
| Committee (`auth.uid()` in `events.member_ids`) | read their event's data; add/edit/delete while the event is `active`; queue messages with `queue_messages()` (spends credits) |
| Committee, at the venue | `check_in(op_id, code, people)` and `undo_check_in(op_id)`; a replayed `op_id` counts nothing (offline phones replay their queue) |
| Invited email | see their invite; join with `claim_invites()` once the email is confirmed |
| Super admin (confirmed `kimambo.erasto@gmail.com`, `mifumoupdates@gmail.com`) | everything, incl. credits, close/reopen, delete, prices |

Super admins are listed in `private.is_super_admin()`; keep `web/src/auth/admins.ts` in step (it only shows the menu).

## Edge Functions (`functions/`)

| Function | What it does | Replaces |
|---|---|---|
| `admin` | Super admin integration keys: list (masked), save (encrypted with `MASTER_KEY`), Send test. Every save/test needs a fresh authenticator code. | `server/` `/admin/integrations*` |
| `send-messages` | Bulk send job: pg_cron calls it every minute; it sends queued messages through Beem SMS and records sent/failed (a failed message gets its credits back). WhatsApp messages stay queued until the WhatsApp provider is chosen. | `server/` `/jobs/send-messages` |
| `send-sms` | Supabase Auth **Send SMS hook**: texts sign-in codes through Beem (sender "Velaro Events") with the keys saved on the Super admin page. | `server/src/otp.js` |

Shared code is in `functions/_shared/`. Other functions read decrypted keys with
`getIntegration(serviceRoleClient, 'sms' | 'whatsapp' | 'payments')` from `_shared/integrations.ts`.

Tests: `cd supabase/functions && deno task test` (CI job `Edge Function tests` also runs `deno lint` and `deno task check`).

### One-time setup on the hosted project

Almost all of it is automatic. After each deploy, `scripts/configure-auth.mjs` (last step of
`.github/workflows/supabase-deploy.yml`) uses the `SUPABASE_ACCESS_TOKEN` secret to:
- create the function secret `MASTER_KEY` once (encrypts the keys saved on the Super admin page; never replaced),
- store the access token as `PLEDGES_MANAGEMENT_TOKEN` (the admin function uses it, behind super admin + 2FA,
  to save the email settings),
- point the **Send SMS hook** at `send-sms` with a fresh `SEND_SMS_HOOK_SECRETS`, turn on **phone sign-in**,
  6-digit codes valid 600 seconds,
- set the **Site URL** and redirect URLs (live site, branch previews, localhost),
- turn on **bulk sending**: `SEND_MESSAGES_SECRET` plus the Vault entries `send_messages_url` and
  `send_messages_secret` that the every-minute pg_cron job reads.

What is left is done on the app's **Super admin** page (only when the app runs on Supabase):
1. **Set up authenticator**: shows a QR code once per super admin; scan it with Google Authenticator or Authy.
   (Fallback: `select private.setup_2fa('<email>');` in the SQL editor.)
2. **Email sending (SMTP)**: host, port, user, password, sender. Supabase's built-in email only reaches project
   team members, so sign-up confirmations need this.
3. **Beem keys**, then **Send test**.

Check the cron job: `select * from cron.job_run_details order by start_time desc limit 5;`
Optional function secrets: `ALLOWED_ORIGINS` (default `https://pledges-8xs.pages.dev,http://localhost:5173`,
branch previews always allowed) and `SITE_HOST` (default `pledges-8xs.pages.dev`, used in the code-autofill line).

### Message credits

One credit = one WhatsApp message, or one SMS part: 160 plain characters (153 per part when longer),
or 70 when the text has characters outside the GSM set such as emoji (67 per part). The web page shows
the same count (`messageCredits` in `web/src/domain/messages.ts`); the database is what charges
(`private.message_credits`). Credits are taken when messages are queued and given back if sending fails.
Server-side jobs (e.g. automatic thank-yous) queue with `private.enqueue_messages(event_id, channel, kind, items)`,
where an item's optional `dedupe_key` makes sure it is only ever queued once per event.

### Automatic thank-yous

`thank_you_plans` holds one plan per event (set on the web app's Thank-yous page). pg_cron runs
`private.run_due_thank_yous()` at five past every hour: from the plan's day and hour (Tanzania time; default
10:00 the day after the event) and for 30 days after, it queues a thank-you for everyone who paid (and,
if chosen, every guest who checked in) who has not had one yet (`dedupe_key = 'thank_you:<contact_id>'`).
Short of credits, nothing is queued and the plan shows `no_credits` until the next run after a top-up.
The committee can also press "Send now" (`send_thank_yous_now(event_id)`). Nothing to set up beyond the
send job above; on plain Postgres (CI) the schedule is skipped.

## Automatic deploys

`.github/workflows/supabase-deploy.yml` runs after CI passes on `main`: `supabase db push` (new migrations)
and `supabase functions deploy` (all Edge Functions). It needs repository secrets `SUPABASE_ACCESS_TOKEN`
and `SUPABASE_DB_PASSWORD`; without them it only warns. Run it by hand from the Actions tab
("Deploy Supabase" → Run workflow) after adding them.

## Moving the live data from Firebase

`scripts/firestore-to-supabase/copy.mjs` copies accounts, events and everything under them, and the public
prices. Run it once the migrations are applied (instructions at the top of the file). It upserts, so it can
be run again right before switching the site over. Email users pick a new password with "Forgot password";
phone users sign in with a code as before. Unsent messages are marked failed rather than sent late.

## Switching the web app to Supabase

Cloudflare Pages → `pledges` → Settings → Environment variables (Production and Preview):
`VITE_DATA_MODE=supabase`, `VITE_SUPABASE_URL=https://zxxhsiklfjsgodenpgqu.supabase.co`,
`VITE_SUPABASE_ANON_KEY=<anon/publishable key>`, then redeploy. Before that, in Supabase Auth set the
Site URL to `https://pledges-8xs.pages.dev` (add `http://localhost:5173` and `https://*.pledges-8xs.pages.dev`
as redirect URLs) and set up custom SMTP so confirmation and reset emails reach real users.

## Sample event (for demos)

`scripts/sample-event.mjs` adds one labelled event, "Sample: Harusi ya Noel & Winnie", owned by the main owner
account, with contributors, pledges, payments, budget and vendors, committee, meetings, cards in every state and
message history. Phone numbers are fake (+255 700 000 xxx) and nothing is queued, so no SMS goes out.
Run it from GitHub: Actions → **Sample event** → Run workflow → `load` (adds or refreshes it) or `remove`.
`node supabase/scripts/sample-event.mjs sql load` prints the SQL instead, for the Supabase SQL editor.
