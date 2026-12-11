// Hosted MCP server for Cloud Run. Environment:
//   PUBLIC_URL                                https address of this service, e.g. https://pledges-mcp-xxxx.a.run.app
//   MCP_TOKEN_SECRET                          random secret (32+ chars) that signs access tokens; keep it in Secret Manager
//   FIREBASE_API_KEY, FIREBASE_PROJECT_ID     same public values as web/.env (FIREBASE_AUTH_DOMAIN, FIREBASE_APP_ID optional)
//   PLEDGES_APP_URL, PLEDGES_API_URL          as for the local server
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
      return { uid: u.uid, email: u.email, emailVerified: u.emailVerified, disabled: u.disabled };
    } catch {
      return null;
    }
  },
};

const provider = new PledgesOAuthProvider(firestoreKv(adminDb()), identity, env.MCP_TOKEN_SECRET ?? '');
const sessions = new Sessions((uid) => adminAuth().createCustomToken(uid), (t) => signInWithToken(config, t, env));
const app = createApp({ publicUrl, provider, ctxFor: (uid) => sessions.ctxFor(uid) });

const port = Number(env.PORT ?? 8080);
const server = app.listen(port, () => console.log(`pledges-mcp (hosted) on :${port}, public ${publicUrl.href}`));
process.on('SIGTERM', () => { server.close(); void sessions.closeAll(); });
