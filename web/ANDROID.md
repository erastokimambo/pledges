# Velaro Events Android app

The Android app is the same React app as the website, packaged with [Capacitor](https://capacitorjs.com).
Every change to `web/` ships to both. The native project lives in `web/android/` and loads the built
`web/dist/` from inside the app, so the app opens without signal and signs in against the same Supabase
backend (phone code or email) as the website.

What the app adds over the website:

| Feature | Where | How |
| --- | --- | --- |
| Add contacts from the phone in bulk | Contacts → Add from phone | Reads the address book (after the person allows it) and opens the usual import preview: duplicates skipped, one-tap undo |
| Scan a guest's card QR | Cards → Scan card | Google's ML Kit code scanner: fast, works offline, no camera permission |
| Share a card link to WhatsApp, SMS... | Card → Share | Android share sheet |
| Back button, launcher icon, splash | | Brand colours (emerald / ivory) |

The website also became an installable PWA (`vite-plugin-pwa`): the app shell is cached, so it opens without
signal. Data still needs a connection; offline check-in at the venue is part of the event-day work.

Native helpers are in `web/src/native/` (`isNative`, `readPhoneContacts`, `scanQr`, `shareLink`, `publicOrigin`).
Pages call these and never import Capacitor plugins directly, so everything still works in a browser.

## Build it

GitHub Actions (`.github/workflows/android.yml`) builds on every PR that touches `web/`, and on `main`:

- **Debug APK**: open the run → Artifacts → `michango-debug-apk`. Install it on any Android phone to test
  (allow "install unknown apps").
- **Signed release** (`.aab` for Google Play, plus an `.apk`): built on `main` and manual runs once the signing
  secrets below exist.

The app reads the same public web config as the website. Set these as **repository Variables**
(Settings → Secrets and variables → Actions → Variables), not secrets, because they are public by design:
`VITE_DATA_MODE=supabase`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optionally `VITE_PUBLIC_URL`
(the website address used in guest card links; default `https://pledges-8xs.pages.dev`). Without them the app
runs on demo data.

On a Mac with Android Studio:

```bash
cd web
npm install
npm run android:sync   # build the web app and copy it into android/ (needs Node 24)
npm run android:open   # open in Android Studio, then Run on a phone or emulator
```

## Publish on Google Play (Era's accounts)

These steps need your own Google account and cannot be done from the repository.

1. **Play Console account.** https://play.google.com/console: one-time US$25 fee, identity check (a few days).
   Choose an organisation account for Mdala Trading Limited if you want the company name on the listing
   (needs a D-U-N-S number), or a personal account.
2. **Create the upload key** once, on your Mac, and keep it safe (a password manager plus a backup).
   Losing it means asking Google to reset it.
   ```bash
   keytool -genkeypair -v -keystore michango-upload.jks -alias michango -keyalg RSA -keysize 2048 -validity 10000
   base64 -i michango-upload.jks | pbcopy   # copies it for the next step
   ```
3. **Add GitHub secrets** (Settings → Secrets and variables → Actions → Secrets):
   `ANDROID_KEYSTORE_BASE64` (the pasted text), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`michango`),
   `ANDROID_KEY_PASSWORD`. Never commit the `.jks` file (it is git-ignored).
4. **Run the workflow** (Actions → Android app → Run workflow) and download `michango-release`.
5. **Create the app** in Play Console: name "Velaro Events", default language Swahili or English, free.
   Turn on Play App Signing (default). Upload the `.aab` to **Internal testing** first and add your team's emails.
6. **Store listing and policies**: short and full description, 512×512 icon (`web/public/icons/icon-512.png`),
   a 1024×500 feature graphic, at least 2 phone screenshots, a privacy policy URL, the Data safety form
   (the app collects names and phone numbers of contacts the user chooses to import, and sign-in phone/email;
   nothing is sold or shared), content rating, and target audience (adults).
   New personal accounts must run a closed test with at least 12 testers for 14 days before production.
7. **Promote** the tested release to Production.

Each later release: merge to `main`, download the new `.aab`, upload it as a new release. The version code is the
workflow run number, so it always goes up.

## Things to know

- **App id** is `com.mdala.michango` (`web/capacitor.config.ts`). It is permanent once uploaded to Play; change it
  before the first upload if you want something else.
- **No SMS inbox reading.** Google Play only lets default SMS apps read the inbox, so mobile-money SMS are still pasted
  into Payments as on the website.
- Email and card links opened from the app always point at the website (`publicOrigin()`), because inside the app the
  page address is `https://localhost`.
