// Firebase client SDK, signed in as the person using the tools.
// Using the client SDK (not firebase-admin) is what makes firestore.rules apply to every call.

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signInWithEmailAndPassword, type Auth, type User } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { createFirestoreStore } from '../../web/src/data/firestore';
import { isSuperAdminEmail } from '../../web/src/auth/admins';
import type { Ctx, McpUser } from './context';
import { makeApi } from './api';

export interface FirebaseConfig {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  appId?: string;
}

export function firebaseConfigFromEnv(env = process.env): FirebaseConfig {
  const apiKey = env.FIREBASE_API_KEY ?? env.VITE_FIREBASE_API_KEY;
  const projectId = env.FIREBASE_PROJECT_ID ?? env.VITE_FIREBASE_PROJECT_ID;
  if (!apiKey || !projectId) throw new Error('Set FIREBASE_API_KEY and FIREBASE_PROJECT_ID (the same public values as web/.env).');
  return {
    apiKey,
    projectId,
    authDomain: env.FIREBASE_AUTH_DOMAIN ?? env.VITE_FIREBASE_AUTH_DOMAIN ?? `${projectId}.firebaseapp.com`,
    appId: env.FIREBASE_APP_ID ?? env.VITE_FIREBASE_APP_ID,
  };
}

export const appUrlFromEnv = (env = process.env) => env.PLEDGES_APP_URL ?? 'https://pledges-8xs.pages.dev';

export function userOf(u: User): McpUser {
  const email = (u.email ?? '').toLowerCase();
  const phone = u.phoneNumber ?? '';
  return {
    uid: u.uid,
    email,
    phone,
    name: u.displayName || email || phone,
    emailVerified: u.emailVerified,
    verified: u.emailVerified || !!phone,
    superAdmin: u.emailVerified && isSuperAdminEmail(email),
  };
}

export interface SignedIn {
  app: FirebaseApp;
  auth: Auth;
  ctx: Ctx;
  close: () => Promise<void>;
}

let seq = 0;

async function signedIn(config: FirebaseConfig, signIn: (auth: Auth) => Promise<User>, env = process.env): Promise<SignedIn> {
  const app = initializeApp(config, `pledges-mcp-${++seq}`);
  const auth = getAuth(app);
  try {
    const u = await signIn(auth);
    const ctx: Ctx = {
      store: createFirestoreStore(getFirestore(app), auth),
      user: userOf(u),
      appUrl: appUrlFromEnv(env),
      api: makeApi(env.PLEDGES_API_URL, () => u.getIdToken()),
    };
    return { app, auth, ctx, close: () => deleteApp(app) };
  } catch (e) {
    await deleteApp(app).catch(() => undefined);
    throw e;
  }
}

/** Local use: the person's own Pledges email and password. */
export const signInWithPassword = (config: FirebaseConfig, email: string, password: string, env = process.env) =>
  signedIn(config, async (auth) => (await signInWithEmailAndPassword(auth, email, password)).user, env);

/** Hosted use: a custom token for a user the OAuth flow already identified. */
export const signInWithToken = (config: FirebaseConfig, customToken: string, env = process.env) =>
  signedIn(config, async (auth) => (await signInWithCustomToken(auth, customToken)).user, env);
