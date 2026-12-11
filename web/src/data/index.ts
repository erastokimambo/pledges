import { initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DataStore } from './repo';
import { createLocalStore } from './local';
import { createFirestoreStore } from './firestore';
import { createSupabaseStore } from './supabase';

const env = import.meta.env;

// VITE_DATA_MODE picks the backend:
//   supabase  -> Supabase (Postgres + Auth), needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
//   firestore -> Firebase (being retired), needs the VITE_FIREBASE_* values
//   anything else -> the browser demo store
export const MODE: 'demo' | 'firestore' | 'supabase' =
  env.VITE_DATA_MODE === 'supabase' && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY ? 'supabase'
  : env.VITE_DATA_MODE === 'firestore' && env.VITE_FIREBASE_API_KEY ? 'firestore'
  : 'demo';

/** A real backend (not the demo store). */
export const LIVE = MODE !== 'demo';

export let auth: Auth | null = null;
export let supabase: SupabaseClient | null = null;
export let store: DataStore;

if (MODE === 'supabase') {
  supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  store = createSupabaseStore(supabase);
} else if (MODE === 'firestore') {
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

/** The API for admin keys and sign-in codes: server/ on Firebase, Edge Functions on Supabase. */
export const API_URL: string =
  MODE === 'supabase' ? `${String(env.VITE_SUPABASE_URL).replace(/\/$/, '')}/functions/v1` : (env.VITE_API_URL ?? '');
