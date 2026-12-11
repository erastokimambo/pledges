// Pledges API on Google Cloud Run.
// - Super admin integration keys (encrypted, behind 2FA)
// - Public guest card page data and RSVP
// - Committee invite claiming
// - Message sending job (called by Cloud Scheduler)
// - Sign-in by text code (otp.js)
import crypto from 'node:crypto';
import express from 'express';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { encrypt, decrypt, mask, verifyTotp } from './crypto.js';
import { providers } from './providers.js';
import { sendQueued } from './jobs.js';
import { createOtp, mountOtp, limiter } from './otp.js';

// Fail loudly in the logs (but keep serving /health) when required settings are missing.
for (const name of ['MASTER_KEY', 'JOB_SECRET', 'ALLOWED_ORIGINS']) {
  if (!process.env[name]) console.warn(`WARNING: ${name} is not set. See server/README.md.`);
}
if (process.env.MASTER_KEY && Buffer.from(process.env.MASTER_KEY, 'base64').length !== 32) {
  console.warn('WARNING: MASTER_KEY must be 32 random bytes, base64-encoded (openssl rand -base64 32).');
}

initializeApp();
const db = getFirestore();
const app = express();
app.use(express.json({ limit: '200kb' }));

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);
app.use((req, res, next) => {
  const o = req.headers.origin;
  if (o && (ALLOWED_ORIGINS.includes(o) || ALLOWED_ORIGINS.includes('*'))) {
    res.set('Access-Control-Allow-Origin', o);
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-OTP');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const PROVIDER_FIELDS = {
  sms: ['apiKey', 'secretKey', 'senderId', 'endpoint'],
  whatsapp: ['accessToken', 'phoneNumberId', 'verifyToken'],
  payments: ['clientId', 'clientSecret'],
};

async function user(req) {
  const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
  if (!token) return null;
  try { return await getAuth().verifyIdToken(token, true); } catch { return null; }
}

// Platform super admins by verified email. Keep in step with superAdmin() in firestore.rules
// and web/src/auth/admins.ts. The superAdmin claim from scripts/setup-2fa.js also counts.
const SUPER_ADMIN_EMAILS = ['kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com'];
const isSuperAdmin = (u) => !!u?.email_verified && (u.superAdmin === true || SUPER_ADMIN_EMAILS.includes(String(u.email ?? '').toLowerCase()));

const requireSuperAdmin = async (req, res, next) => {
  const u = await user(req);
  if (!isSuperAdmin(u)) return res.status(403).json({ error: 'Super admin only' });
  req.user = u;
  next();
};

/** Every key view or change needs a fresh authenticator code. */
const requireOtp = async (req, res, next) => {
  const snap = await db.doc(`adminSecrets/${req.user.uid}`).get();
  const secret = snap.get('totpSecret');
  if (!secret) return res.status(403).json({ error: '2FA is not set up for this account. Run scripts/setup-2fa.js.' });
  if (!verifyTotp(secret, req.headers['x-otp'])) return res.status(401).json({ error: 'Authenticator code is not correct.' });
  next();
};

app.get('/health', (_req, res) => res.json({ ok: true }));

// ---- Integration keys ----
app.get('/admin/integrations', requireSuperAdmin, async (_req, res) => {
  const snap = await db.collection('integrations').get();
  const out = {};
  snap.forEach((d) => { out[d.id] = Object.fromEntries(Object.entries(d.get('fields') ?? {}).map(([k, v]) => [k, mask(v)])); });
  res.json(out);
});

app.put('/admin/integrations/:provider', requireSuperAdmin, requireOtp, async (req, res) => {
  const allowed = PROVIDER_FIELDS[req.params.provider];
  if (!allowed) return res.status(404).json({ error: 'Unknown provider' });
  const ref = db.doc(`integrations/${req.params.provider}`);
  const fields = (await ref.get()).get('fields') ?? {};
  for (const [k, v] of Object.entries(req.body ?? {})) if (allowed.includes(k) && typeof v === 'string' && v.trim()) fields[k] = encrypt(v.trim());
  await ref.set({ fields, updatedAt: FieldValue.serverTimestamp(), updatedBy: req.user.uid });
  await db.collection('audit').add({ eventId: '_platform', actorId: req.user.uid, action: 'update_integration', target: req.params.provider, createdAt: new Date().toISOString() });
  res.json(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, mask(v)])));
});

/** Sends one test message with the saved keys, so a super admin can check them right away. */
app.post('/admin/integrations/:provider/test', requireSuperAdmin, requireOtp, async (req, res) => {
  const send = providers[req.params.provider];
  if (!send) return res.status(404).json({ error: 'This provider cannot send messages' });
  const phone = String(req.body?.phone ?? '').trim();
  if (!phone) return res.status(400).json({ error: 'Enter a phone number to send the test to' });
  try {
    await send(await settingsFor(req.params.provider), { phone, body: 'Pledges test message. Ujumbe wa majaribio.' });
  } catch (e) {
    return res.status(502).json({ error: String(e?.message ?? e) });
  }
  await db.collection('audit').add({ eventId: '_platform', actorId: req.user.uid, action: 'test_integration', target: req.params.provider, createdAt: new Date().toISOString() });
  res.json({ ok: true });
});

async function settingsFor(provider) {
  const fields = (await db.doc(`integrations/${provider}`).get()).get('fields') ?? {};
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decrypt(v)]));
}

// ---- Public guest card ----
app.get('/public/cards/:code', async (req, res) => {
  const q = await db.collection('cards').where('code', '==', req.params.code).limit(1).get();
  const card = q.docs[0];
  if (!card) return res.status(404).json({ error: 'Not found' });
  const [ev, contact] = await Promise.all([db.doc(`events/${card.get('eventId')}`).get(), db.doc(`contacts/${card.get('contactId')}`).get()]);
  const c = card.data();
  res.json({
    card: { id: card.id, code: c.code, type: c.type, headcount: c.headcount, rsvp: c.rsvp, checkedIn: c.checkedIn, eventId: c.eventId, contactId: c.contactId, createdAt: c.createdAt },
    event: { id: ev.id, name: ev.get('name'), date: ev.get('date'), venue: ev.get('venue') },
    guest: contact.get('name') ?? '',
  });
});

app.post('/public/cards/:code/rsvp', async (req, res) => {
  const rsvp = req.body?.rsvp;
  if (!['yes', 'no'].includes(rsvp)) return res.status(400).json({ error: 'rsvp must be yes or no' });
  const q = await db.collection('cards').where('code', '==', req.params.code).limit(1).get();
  if (q.empty) return res.status(404).json({ error: 'Not found' });
  await q.docs[0].ref.update({ rsvp });
  res.json({ ok: true });
});

// ---- Committee invites: add the signed-in user to events they were invited to by email ----
app.post('/me/claim-invites', async (req, res) => {
  const u = await user(req);
  if (!u?.email) return res.status(401).json({ error: 'Sign in first' });
  const invites = await db.collection('members').where('email', '==', u.email.toLowerCase()).get();
  let n = 0;
  for (const m of invites.docs) {
    if (m.get('userId')) continue;
    await m.ref.update({ userId: u.uid });
    await db.doc(`events/${m.get('eventId')}`).update({ memberIds: FieldValue.arrayUnion(u.uid) });
    n++;
  }
  res.json({ claimed: n });
});

// ---- Message sending job (Cloud Scheduler, every few minutes) ----
app.post('/jobs/send-messages', async (req, res) => {
  if (!process.env.JOB_SECRET || req.headers['x-job-secret'] !== process.env.JOB_SECRET) return res.sendStatus(403);
  const out = await sendQueued({ db, providers, settingsFor });
  console.log('send-messages', JSON.stringify(out));
  res.json(out);
});

// ---- Sign-in by text code (Beem SMS, same keys as event messages) ----
// Codes are hashed with OTP_SECRET, or a key derived from MASTER_KEY when it isn't set.
const otpSecret = process.env.OTP_SECRET
  || (process.env.MASTER_KEY ? crypto.createHmac('sha256', Buffer.from(process.env.MASTER_KEY, 'base64')).update('pledges-otp').digest('hex') : '');
if (otpSecret) {
  const otp = createOtp({
    secret: otpSecret,
    store: {
      // otpCodes is closed to the web app in firestore.rules; only this server reads it.
      get: async (phone) => (await db.doc(`otpCodes/${phone}`).get()).data() ?? null,
      set: (phone, rec) => db.doc(`otpCodes/${phone}`).set(rec),
    },
    send: async (phone, body) => providers.sms(await settingsFor('sms'), { phone, body }),
    async tokenFor(phone) {
      let uid, isNew = false;
      try { uid = (await getAuth().getUserByPhoneNumber(phone)).uid; }
      catch (e) {
        if (e.code !== 'auth/user-not-found') throw e;
        uid = (await getAuth().createUser({ phoneNumber: phone })).uid;
        isNew = true;
      }
      return { token: await getAuth().createCustomToken(uid), isNew };
    },
  });
  mountOtp(app, { otp, allow: limiter(), origins: ALLOWED_ORIGINS });
} else {
  console.warn('Sign-in by text code is off: set OTP_SECRET or MASTER_KEY.');
}

// JSON errors instead of Express's HTML page; details stay in the logs.
app.use((err, _req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(err.status ?? 500).json({ error: err.expose ? err.message : 'Server error' });
});

const port = Number(process.env.PORT ?? 8080);
app.listen(port, () => console.log(`pledges-api on :${port}`));
