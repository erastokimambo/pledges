# Pledges API (`server/`)

Small Express API that runs on Google Cloud Run next to Firestore (project `pledges-c87df`).

| Route | Who | What |
| --- | --- | --- |
| `GET /health` | anyone | `{ "ok": true }` |
| `GET /admin/integrations` | super admin | Saved keys, masked to the last 4 characters |
| `PUT /admin/integrations/:provider` | super admin + 2FA code | Save keys for `sms`, `whatsapp` or `payments` (encrypted with `MASTER_KEY`) |
| `POST /admin/integrations/:provider/test` | super admin + 2FA code | Send one test SMS / WhatsApp to `{ "phone": "+255…" }` |
| `POST /jobs/send-messages` | Cloud Scheduler (`X-Job-Secret`) | Sends queued messages |
| `GET /public/cards/:code`, `POST /public/cards/:code/rsvp` | guests | Card page data and RSVP |
| `POST /me/claim-invites` | signed-in user | Joins events they were invited to |

## Who is a super admin

A signed-in user with a **verified email** in `SUPER_ADMIN_EMAILS` (`src/index.js`), the same list as `firestore.rules` and `web/src/auth/admins.ts`; keep all three in step. A `superAdmin: true` custom claim (set by `scripts/setup-2fa.js`) also counts. Viewing masked keys needs only that; saving or testing keys also needs the 2FA code from `scripts/setup-2fa.js`.

## Where keys live

- **Provider keys (Beem Africa SMS, WhatsApp, payments) are entered only on the Super admin page** in the web app. The browser sends them once to this API, which encrypts them (AES-256-GCM) into Firestore `integrations/*`. Firestore rules block all client reads. Nothing about them goes in code, GitHub or Cloud Run settings.
- **Cloud Run holds only three settings:**

| Variable | What | How to make it |
| --- | --- | --- |
| `MASTER_KEY` | Encrypts the provider keys. **Never change or lose it**: keys saved with an old one can't be read and must be entered again. | `openssl rand -base64 32` |
| `JOB_SECRET` | Shared secret Cloud Scheduler sends as `X-Job-Secret` | `openssl rand -hex 32` |
| `ALLOWED_ORIGINS` | Web origins allowed to call the API, comma-separated | `https://pledges-8xs.pages.dev` (add the custom domain later) |
| `OTP_SECRET` (optional) | Hashes sign-in text codes. If unset, derived from `MASTER_KEY` | `openssl rand -hex 32` |

`PORT` is set by Cloud Run. Firestore and Firebase Auth use the service's own Google identity, so no key file is needed.

## SMS: Beem Africa, sender "Velaro Events"

`src/providers.js` sends through Beem's `https://apisms.beem.africa/v1/send` with Basic auth (`apiKey:secretKey`). The sender name is **Velaro Events** unless another is saved on the Super admin page. Beem only delivers from a sender name that is registered and approved in your Beem account, so request "Velaro Events" there first (Beem dashboard → Sender names). Numbers are sent as `2557…`.

Message flow: the web app writes `messages` with `status: "queued"`. Every run of `/jobs/send-messages` claims each one (`queued → sending`) so overlapping runs never double-send, then marks it `sent` or `failed` with the reason. If a channel has no keys yet, its messages stay `queued` and go out once keys are saved.

## Run and test locally

```bash
cd server
npm ci
npm test                      # crypto, Beem/WhatsApp providers, send job
cp .env.example .env          # fill in; .env is git-ignored
gcloud auth application-default login
set -a; . ./.env; set +a; npm start   # http://localhost:8080/health
```

Node 24 is required (a firebase-admin dependency needs it). The Docker image uses `node:24-slim` and runs as the non-root `node` user.

## Deploy (one time, about 20 minutes)

Run these from a terminal with the [gcloud CLI](https://cloud.google.com/sdk/docs/install), signed in with the Google account that owns the Firebase project.

**1. Upgrade Firebase to the Blaze plan.** Firebase console → project `pledges-c87df` → bottom-left "Upgrade" → Blaze (pay as you go). Set a budget alert (e.g. $10) under Google Cloud → Billing → Budgets. At this app's size Cloud Run, Scheduler and Secret Manager should stay inside the free tiers.

**2. Turn on the APIs.**

```bash
gcloud config set project pledges-c87df
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com iamcredentials.googleapis.com
```

**3. Create the secrets** (they are typed into Secret Manager, never saved to a file):

```bash
openssl rand -base64 32 | tr -d '\n' | gcloud secrets create pledges-master-key --data-file=-
openssl rand -hex 32    | tr -d '\n' | gcloud secrets create pledges-job-secret --data-file=-
```

**4. Create a service account for the API** with only what it needs:

```bash
gcloud iam service-accounts create pledges-api
SA=pledges-api@pledges-c87df.iam.gserviceaccount.com
for role in roles/datastore.user roles/firebaseauth.admin roles/secretmanager.secretAccessor; do
  gcloud projects add-iam-policy-binding pledges-c87df --member=serviceAccount:$SA --role=$role
done
# Sign-in by text code creates Firebase custom tokens, which the service signs as itself:
gcloud iam service-accounts add-iam-policy-binding $SA --member=serviceAccount:$SA \
  --role=roles/iam.serviceAccountTokenCreator
```

`firebaseauth.admin` is needed because sign-in by text code creates accounts for new phone numbers.

**5. Deploy to Cloud Run** (from the repo root; builds `server/Dockerfile` with Cloud Build). Johannesburg, same region as Firestore:

```bash
gcloud run deploy pledges-api --source server --region africa-south1 \
  --service-account $SA --allow-unauthenticated \
  --set-secrets MASTER_KEY=pledges-master-key:latest,JOB_SECRET=pledges-job-secret:latest \
  --set-env-vars "^@^ALLOWED_ORIGINS=https://pledges-8xs.pages.dev" \
  --min-instances 0 --max-instances 3 --memory 512Mi
```

`--allow-unauthenticated` is needed because the browser calls the API directly; every route does its own check (Firebase sign-in, super admin + 2FA, job secret). The command prints the service URL, like `https://pledges-api-xxxxx.africa-south1.run.app`. Check it: `curl $URL/health` → `{"ok":true}`.

**6. Schedule the send job** every 5 minutes. If `africa-south1` isn't offered for Cloud Scheduler, use `europe-west1`; it only makes the HTTP call.

```bash
URL=$(gcloud run services describe pledges-api --region africa-south1 --format 'value(status.url)')
gcloud scheduler jobs create http pledges-send-messages --location europe-west1 \
  --schedule "*/5 * * * *" --time-zone "Africa/Dar_es_Salaam" \
  --uri "$URL/jobs/send-messages" --http-method POST \
  --headers "X-Job-Secret=$(gcloud secrets versions access latest --secret pledges-job-secret)"
gcloud scheduler jobs run pledges-send-messages --location europe-west1   # try it now
```

**7. Point the web app at the API.** Cloudflare Pages → project `pledges` → Settings → Variables: set `VITE_API_URL` to the service URL, then redeploy (push to `main` or "Retry deployment").

**8. Set up your super admin 2FA** (once per admin):

```bash
cd server && npm ci
gcloud auth application-default login
GOOGLE_CLOUD_PROJECT=pledges-c87df node scripts/setup-2fa.js you@example.com
```

Scan the printed link in Google Authenticator or Authy, then sign out and back in to the web app.

**9. Enter the keys.** Web app → Super admin → type the 6-digit authenticator code → fill **Beem Africa SMS** (API key, secret key; sender name empty means "Velaro Events") → Save → enter your phone in "Test phone number" → **Send test**. Do the same for WhatsApp once a provider is chosen.

## Still open

- **WhatsApp provider.** The code uses Meta's WhatsApp Business Cloud API. It needs a Meta Business account, a verified number and **approved message templates** for messages you start (invites, reminders). A Tanzanian reseller (Beem also offers WhatsApp) would need its own small provider in `src/providers.js`.
- **Credits.** The web app deducts event credits when messages are queued; the job does not refund credits for failed messages.

## Updating

Re-run step 5 after changes. Logs: `gcloud run services logs read pledges-api --region africa-south1`. A startup line `WARNING: MASTER_KEY is not set` means a setting is missing.
