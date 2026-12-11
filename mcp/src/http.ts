// Hosted MCP server for Cloud Run. Environment:
//   PUBLIC_URL                                https address of this service, e.g. https://pledges-mcp-xxxx.a.run.app
//   MCP_TOKEN_SECRET                          random secret (32+ chars) that signs access tokens; keep it in Secret Manager
//   FIREBASE_API_KEY, FIREBASE_PROJECT_ID     same public values as web/.env (FIREBASE_AUTH_DOMAIN, FIREBASE_APP_ID optional)
//   PLEDGES_APP_URL                           as for the local server
//   PLEDGES_API_URL                           Pledges API (server/): integration keys, and sign-in by texted code
// The service account needs "Service Account Token Creator" on itself (to mint custom tokens)
// and Firestore access for the OAuth state collection `mcpOAuth`.

import { initializeApp as initAdmin } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminDb } from 'firebase-admin/firestore';
import { createApp } from './app';
import { firebaseConfigFromEnv, signInWithToken } from './firebase';
import { firestoreKv } from './kv';
import { PledgesOAuthProvider, type Identity } from './oauth';
import { Sessions } from './sessions';

const env = process.env;
const config = firebaseConfigFromEnv(env);
if (!env.PUBLIC_URL) throw new Error('Set PUBLIC_URL to this service\'s https address.');
const publicUrl = new URL(env.PUBLIC_URL);

initAdmin({ projectId: config.projectId });

async function otpCall<T>(path: string, body: unknown, clientIp: string): Promise<T> {
  const r = await fetch(`${env.PLEDGES_API_URL!.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    // server/ limits attempts per visitor by the first X-Forwarded-For address, so pass the person's own.
    headers: { 'Content-Type': 'application/json', ...(clientIp ? { 'X-Forwarded-For': clientIp } : {}) },
    body: JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(data.error ?? 'server');
  return data;
}

const identity: Identity = {
  async verifyPassword(email, password) {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(config.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    if (!r.ok) throw new Error('bad credentials');
    const { localId } = (await r.json()) as { localId: string };
    return { uid: localId };
  },
  async getUser(uid) {
    try {
      const u = await adminAuth().getUser(uid);
      return { uid: u.uid, email: u.email, phoneNumber: u.phoneNumber, emailVerified: u.emailVerified, disabled: u.disabled };
    } catch {
      return null;
    }
  },
  // Sign-in by texted code goes through server/ (Beem SMS, codes in otpCodes), the same as the web app.
  phone: env.PLEDGES_API_URL ? {
    async send(phone, clientIp) {
      return otpCall<{ phone: string }>('/auth/otp/send', { phone }, clientIp);
    },
    async verify(phone, code, clientIp) {
      const { customToken } = await otpCall<{ customToken: string }>('/auth/otp/verify', { phone, code }, clientIp);
      // Exchange the token server/ minted, then check the result: we only trust a verified Firebase ID token.
      const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(config.apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      });
      if (!r.ok) throw new Error('signin_failed');
      const { idToken } = (await r.json()) as { idToken: string };
      return { uid: (await adminAuth().verifyIdToken(idToken)).uid };
    },
  } : undefined,
};

const provider = new PledgesOAuthProvider(firestoreKv(adminDb()), identity, env.MCP_TOKEN_SECRET ?? '');
const sessions = new Sessions((uid) => adminAuth().createCustomToken(uid), (t) => signInWithToken(config, t, env));
const app = createApp({ publicUrl, provider, ctxFor: (uid) => sessions.ctxFor(uid) });

const port = Number(env.PORT ?? 8080);
const server = app.listen(port, () => console.log(`pledges-mcp (hosted) on :${port}, public ${publicUrl.href}`));
process.on('SIGTERM', () => { server.close(); void sessions.closeAll(); });
