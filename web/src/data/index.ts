import { initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import type { DataStore } from './repo';
import { createLocalStore } from './local';
import { createFirestoreStore } from './firestore';

const env = import.meta.env;

// VITE_DATA_MODE=firestore uses Firebase; anything else runs the browser demo store.
export const MODE: 'demo' | 'firestore' =
  env.VITE_DATA_MODE === 'firestore' && env.VITE_FIREBASE_API_KEY ? 'firestore' : 'demo';

export let auth: Auth | null = null;
export let store: DataStore;

if (MODE === 'firestore') {
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  auth = getAuth(app);
  store = createFirestoreStore(getFirestore(app), auth);
} else {
  store = createLocalStore();
}

export const API_URL: string = env.VITE_API_URL ?? '';
