// Hosted MCP server (any Node host: Cloud Run, Fly.io, Render...). Environment:
//   PUBLIC_URL                         https address of this service
//   MCP_TOKEN_SECRET                   random secret (32+ chars) that signs access tokens
//   SUPABASE_URL, SUPABASE_ANON_KEY    same public values as web/.env
//   SUPABASE_SERVICE_ROLE_KEY          only for this server's own table mcp_oauth (OAuth state and each
//                                      person's session) and to check an account is still active.
//                                      Never used for event data.
//   PLEDGES_APP_URL                    as for the local server

import { createClient } from '@supabase/supabase-js';
import { otpCode } from '../../web/src/auth/errors';
import { normalizePhone } from '../../web/src/domain/phone';
import { createApp } from './app';
import { sessionStorageFor, supabaseKv } from './kv';
import { PledgesOAuthProvider, type Identity } from './oauth';
import { Sessions } from './sessions';
import { contextFor, newClient, supabaseConfigFromEnv } from './supabase';

const env = process.env;
const config = supabaseConfigFromEnv(env);
if (!env.PUBLIC_URL) throw new Error('Set PUBLIC_URL to this service\'s https address.');
if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY (used only for the mcp_oauth table).');
const publicUrl = new URL(env.PUBLIC_URL);

const admin = createClient(config.url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const kv = supabaseKv(admin);

/** Signs in on a fresh client whose session is saved under the person's id, and returns that id. */
async function keepSession(signIn: (c: ReturnType<typeof newClient>) => Promise<{ user: { id: string } | null; session: unknown } | null>) {
  const temp = newClient(config); // in-memory session
  const out = await signIn(temp);
  if (!out?.user || !out.session) throw new Error('signin_failed');
  await sessionStorageFor(kv, out.user.id).setItem('', JSON.stringify(out.session));
  temp.auth.stopAutoRefresh();
  await sessions.forget(out.user.id);
  return { uid: out.user.id };
}

const identity: Identity = {
  async verifyPassword(email, password) {
    return keepSession(async (c) => {
      const { data, error } = await c.auth.signInWithPassword({ email, password });
      if (error) throw new Error('bad credentials');
      return data;
    });
  },
  async getUser(uid) {
    const { data, error } = await admin.auth.admin.getUserById(uid);
    if (error || !data.user) return null;
    const u = data.user;
    const banned = !!u.banned_until && new Date(u.banned_until).getTime() > Date.now();
    return {
      uid: u.id,
      email: u.email,
      phoneNumber: u.phone && u.phone_confirmed_at ? '+' + u.phone.replace(/^\+/, '') : undefined,
      emailVerified: !!u.email_confirmed_at,
      disabled: banned,
    };
  },
  // Sign-in by texted code: Supabase Auth makes the code and the Send SMS hook texts it through Beem.
  phone: {
    async send(raw) {
      const phone = normalizePhone(raw);
      if (!phone) throw new Error('bad_phone');
      const c = newClient(config);
      const { error } = await c.auth.signInWithOtp({ phone });
      if (error) throw new Error(otpCode(error));
      return { phone, wait: 60 };
    },
    async verify(raw, code) {
      const phone = normalizePhone(raw);
      if (!phone || !/^\d{6}$/.test(code)) throw new Error('bad_code');
      return keepSession(async (c) => {
        const { data, error } = await c.auth.verifyOtp({ phone, token: code, type: 'sms' });
        if (error) throw new Error(otpCode(error) === 'wrong_code' ? 'bad_code' : otpCode(error));
        return data;
      });
    },
  },
};

const provider = new PledgesOAuthProvider(kv, identity, env.MCP_TOKEN_SECRET ?? '');
const sessions: Sessions = new Sessions(async (uid) => {
  const client = newClient(config, sessionStorageFor(kv, uid));
  return contextFor(client, config, env);
});
const app = createApp({ publicUrl, provider, ctxFor: (uid) => sessions.ctxFor(uid) });

const port = Number(env.PORT ?? 8080);
const server = app.listen(port, () => console.log(`pledges-mcp (hosted) on :${port}, public ${publicUrl.href}`));
process.on('SIGTERM', () => { server.close(); void sessions.closeAll(); });
