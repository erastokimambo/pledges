// Super admin API for integration keys (replaces the /admin/* routes of server/).
//   GET  /admin/integrations                  masked keys for every provider
//   PUT  /admin/integrations/:provider        save keys (needs a fresh authenticator code in X-OTP)
//   POST /admin/integrations/:provider/test   send one test message with the saved keys (X-OTP too)
// Only the last four characters of a key ever come back to the browser.
import { encrypt, mask, verifyTotp, type Box } from './crypto.ts';
import { PROVIDER_FIELDS, providers as defaultProviders, type Send } from './providers.ts';
import { cors, json } from './http.ts';
import { isSuperAdmin, settingsFor, type AuthUser, type Store } from './store.ts';

export interface AdminDeps {
  store: Store;
  key: () => Uint8Array;
  /** The signed-in user behind a bearer token, or null. */
  userFor(token: string): Promise<AuthUser | null>;
  origins: string[];
  providers?: Record<string, Send>;
  now?: () => number;
}

const masked = (fields: Record<string, Box>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, mask(v)]));

export function adminHandler(deps: AdminDeps) {
  const providers = deps.providers ?? defaultProviders;
  return async (req: Request): Promise<Response> => {
    const h = cors(req, deps.origins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const reply = (status: number, body: unknown) => json(status, body, h);
    try {
      // Path after the function name: /admin/integrations[/provider[/test]]
      const parts = new URL(req.url).pathname.split('/').filter(Boolean);
      const at = parts.indexOf('integrations');
      if (at < 0) return reply(404, { error: 'Not found' });
      const [provider, action] = parts.slice(at + 1);

      const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
      const user = token ? await deps.userFor(token) : null;
      if (!isSuperAdmin(user)) return reply(403, { error: 'Super admin only' });

      if (req.method === 'GET' && !provider) {
        const all = await deps.store.allIntegrations();
        return reply(200, Object.fromEntries(Object.entries(all).map(([p, f]) => [p, masked(f)])));
      }

      // Every key change or test needs a fresh authenticator code.
      const secret = await deps.store.totpSecret(user!.id);
      if (!secret) return reply(403, { error: '2FA is not set up for this account. See supabase/README.md (select private.setup_2fa(...)).' });
      if (!verifyTotp(secret, req.headers.get('x-otp'), deps.now?.())) return reply(401, { error: 'Authenticator code is not correct.' });

      if (req.method === 'PUT' && provider && !action) {
        const allowed = PROVIDER_FIELDS[provider];
        if (!allowed) return reply(404, { error: 'Unknown provider' });
        const body = await req.json().catch(() => ({}));
        const fields = await deps.store.integration(provider);
        for (const [k, v] of Object.entries(body ?? {})) {
          if (allowed.includes(k) && typeof v === 'string' && v.trim()) fields[k] = encrypt(deps.key(), v.trim());
        }
        await deps.store.saveIntegration(provider, fields, user!.id);
        await deps.store.audit(user!.id, 'update_integration', provider);
        return reply(200, masked(fields));
      }

      if (req.method === 'POST' && provider && action === 'test') {
        const send = providers[provider];
        if (!send) return reply(404, { error: 'This provider cannot send messages' });
        const body = await req.json().catch(() => ({}));
        const phone = String(body?.phone ?? '').trim();
        if (!phone) return reply(400, { error: 'Enter a phone number to send the test to' });
        try {
          await send(await settingsFor(deps.store, deps.key(), provider), { phone, body: 'Pledges test message. Ujumbe wa majaribio.' });
        } catch (e) {
          return reply(502, { error: String((e as Error)?.message ?? e) });
        }
        await deps.store.audit(user!.id, 'test_integration', provider);
        return reply(200, { ok: true });
      }
      return reply(404, { error: 'Not found' });
    } catch (e) {
      console.error(e);
      return reply(500, { error: 'Server error' });
    }
  };
}
