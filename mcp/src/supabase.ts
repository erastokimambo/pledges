// Supabase client signed in as the person using the tools. The client uses the public anon key and the
// person's own session, so the database's Row-Level Security applies to every call (never the service role).

import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { createSupabaseStore } from '../../web/src/data/supabase';
import { isSuperAdminEmail } from '../../web/src/auth/admins';
import type { Ctx, McpUser } from './context';
import { makeApi } from './api';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export function supabaseConfigFromEnv(env = process.env): SupabaseConfig {
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('Set SUPABASE_URL and SUPABASE_ANON_KEY (the same public values as web/.env).');
  return { url: url.replace(/\/$/, ''), anonKey };
}

export const appUrlFromEnv = (env = process.env) => env.PLEDGES_APP_URL ?? 'https://pledges-8xs.pages.dev';

export function userOf(u: User): McpUser {
  const email = (u.email ?? '').toLowerCase();
  const phone = u.phone ? '+' + u.phone.replace(/^\+/, '') : '';
  const emailVerified = !!u.email_confirmed_at;
  const name = String(u.user_metadata?.name ?? '').trim();
  return {
    uid: u.id,
    email,
    phone,
    name: name || email || phone,
    emailVerified,
    verified: emailVerified || (!!u.phone && !!u.phone_confirmed_at),
    superAdmin: emailVerified && isSuperAdminEmail(email),
  };
}

/** Where a hosted session keeps its tokens between requests (supabase-js storage interface). */
export interface SessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SignedIn {
  client: SupabaseClient;
  ctx: Ctx;
  close: () => Promise<void>;
}

export function newClient(config: SupabaseConfig, storage?: SessionStorage): SupabaseClient {
  return createClient(config.url, config.anonKey, {
    auth: storage
      ? { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      : { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

/** Builds the tool context for a client that already holds a session. */
export async function contextFor(client: SupabaseClient, config: SupabaseConfig, env = process.env): Promise<SignedIn> {
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error('Not signed in');
  const ctx: Ctx = {
    // web/ and mcp/ each install supabase-js; the cast bridges the two (identical) copies of its types.
    store: createSupabaseStore(client as unknown as Parameters<typeof createSupabaseStore>[0]),
    user: userOf(data.user),
    appUrl: appUrlFromEnv(env),
    shortUrl: env.PLEDGES_SHORT_URL || undefined,
    api: makeApi(`${config.url}/functions/v1`, async () => (await client.auth.getSession()).data.session?.access_token ?? ''),
  };
  return {
    client,
    ctx,
    close: async () => {
      client.auth.stopAutoRefresh();
      await client.removeAllChannels();
    },
  };
}

/** Local use: the person's own Pledges email and password. */
export async function signInWithPassword(config: SupabaseConfig, email: string, password: string, env = process.env): Promise<SignedIn> {
  const client = newClient(config);
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.code === 'email_not_confirmed' ? 'Confirm your email address first (check your inbox), as the web app requires.' : 'Wrong email or password.');
  return contextFor(client, config, env);
}

/**
 * Hosted on Cloudflare: a client that sends the person's own access token on every call (Row-Level Security
 * applies) and never refreshes or stores it. The OAuth grant holds the session and refreshes it.
 */
export async function contextForToken(config: SupabaseConfig, accessToken: string, appUrl: string): Promise<Ctx> {
  const client = createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data.user) throw new Error('Not signed in');
  return {
    store: createSupabaseStore(client as unknown as Parameters<typeof createSupabaseStore>[0]),
    user: userOf(data.user),
    appUrl,
    api: makeApi(`${config.url}/functions/v1`, async () => accessToken),
  };
}
