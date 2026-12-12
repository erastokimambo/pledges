// Super admin API (replaces the /admin/* routes of server/).
//   GET  /admin/integrations                  masked keys for every provider (?detail=1: { mask, updatedAt } per key)
//   PUT  /admin/integrations/:provider        add or update secrets (needs a fresh authenticator code in X-OTP)
//   DELETE /admin/integrations/:provider/:name remove one secret (X-OTP)
//   POST /admin/integrations/:provider/test   send one test message with the saved keys (X-OTP too)
//   GET  /admin/sms-gateway                   { gateway: 'beem' | 'nextsms' } (which one sends texts)
//   PUT  /admin/sms-gateway                   choose it { gateway } (X-OTP)
//   GET  /admin/2fa                           { enrolled }
//   POST /admin/2fa/setup                     first-time authenticator setup; refused once set up
//   POST /admin/2fa/verify                    check a code (X-OTP) without changing anything
//   GET  /admin/smtp                          email sending settings (never the password)
//   PUT  /admin/smtp                          change them (X-OTP)
// Only the last four characters of a key ever come back to the browser.
import { encrypt, mask, newTotpSecret, verifyTotp, type Box } from './crypto.ts';
import { SMTP_FIELDS, type Mgmt } from './mgmt.ts';
import { PROVIDER_FIELDS, SECRET_NAME, MAX_SECRETS, SMS_GATEWAYS, providers as defaultProviders, type Send } from './providers.ts';
import { cors, json } from './http.ts';
import { isSuperAdmin, settingsFor, smsGateway, type AuthUser, type Store } from './store.ts';

export interface AdminDeps {
  store: Store;
  key: () => Uint8Array;
  /** The signed-in user behind a bearer token, or null. */
  userFor(token: string): Promise<AuthUser | null>;
  origins: string[];
  providers?: Record<string, Send>;
  now?: () => number;
  /** Supabase Management API; null when PLEDGES_MANAGEMENT_TOKEN is not set. */
  mgmt?: Mgmt | null;
}

const masked = (fields: Record<string, Box>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, mask(v)]));
/** Like GitHub repository secrets: the value never comes back, only its last four characters and when it was saved. */
const detailed = (fields: Record<string, Box>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { mask: mask(v), updatedAt: v.at ?? null }]));

export function adminHandler(deps: AdminDeps) {
  const providers = deps.providers ?? defaultProviders;
  return async (req: Request): Promise<Response> => {
    const h = cors(req, deps.origins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const reply = (status: number, body: unknown) => json(status, body, h);
    try {
      // Path after the function name: /admin/<section>[/a[/b]]
      const parts = new URL(req.url).pathname.split('/').filter(Boolean);
      const at = parts.findIndex((p) => p === 'integrations' || p === 'smtp' || p === '2fa' || p === 'sms-gateway');
      if (at < 0) return reply(404, { error: 'Not found' });
      const section = parts[at];
      const [provider, action] = parts.slice(at + 1);

      const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
      const user = token ? await deps.userFor(token) : null;
      if (!isSuperAdmin(user)) return reply(403, { error: 'Super admin only' });

      if (section === '2fa') {
        const has = !!(await deps.store.totpSecret(user!.id));
        if (req.method === 'GET' && !provider) return reply(200, { enrolled: has });
        if (req.method === 'POST' && provider === 'setup') {
          // First time only: once set up, changing it needs the SQL editor (private.setup_2fa), so a stolen
          // session can't swap in its own authenticator.
          if (has || !deps.store.addTotpSecret) return reply(409, { error: 'Two-step codes are already set up for this account.' });
          const secret = newTotpSecret();
          if (!(await deps.store.addTotpSecret(user!.id, secret))) return reply(409, { error: 'Two-step codes are already set up for this account.' });
          await deps.store.audit(user!.id, 'setup_2fa', String(user!.email ?? ''));
          const label = encodeURIComponent(`Pledges:${String(user!.email ?? '').toLowerCase()}`);
          return reply(200, { secret, otpauth: `otpauth://totp/${label}?secret=${secret}&issuer=Pledges` });
        }
        if (req.method === 'POST' && provider === 'verify') {
          // Lets the admin check a code right after scanning the QR, before it is needed for a save.
          const secret = await deps.store.totpSecret(user!.id);
          if (!secret) return reply(403, { error: 'Two-step codes are not set up for this account yet.' });
          if (!verifyTotp(secret, req.headers.get('x-otp'), deps.now?.())) return reply(401, { error: 'Authenticator code is not correct.' });
          return reply(200, { ok: true });
        }
        return reply(404, { error: 'Not found' });
      }

      if (section === 'smtp' && req.method === 'GET') {
        if (!deps.mgmt) return reply(503, { error: 'Email settings need PLEDGES_MANAGEMENT_TOKEN (set by the deploy workflow).' });
        const cfg = await deps.mgmt.getAuthConfig();
        const out: Record<string, string> = {};
        for (const [k, api] of Object.entries(SMTP_FIELDS)) if (k !== 'pass' && cfg[api] != null) out[k] = String(cfg[api]);
        return reply(200, { ...out, set: !!cfg.smtp_host });
      }

      if (section === 'sms-gateway' && req.method === 'GET') return reply(200, { gateway: await smsGateway(deps.store, deps.key()) });

      if (section === 'integrations' && req.method === 'GET' && !provider) {
        const all = await deps.store.allIntegrations();
        const view = new URL(req.url).searchParams.get('detail') ? detailed : masked;
        return reply(200, Object.fromEntries(Object.entries(all).filter(([p]) => p !== 'sms_gateway').map(([p, f]) => [p, view(f)])));
      }

      // Every key change or test needs a fresh authenticator code.
      const secret = await deps.store.totpSecret(user!.id);
      if (!secret) return reply(403, { error: '2FA is not set up for this account. See supabase/README.md (select private.setup_2fa(...)).' });
      if (!verifyTotp(secret, req.headers.get('x-otp'), deps.now?.())) return reply(401, { error: 'Authenticator code is not correct.' });

      if (section === 'smtp' && req.method === 'PUT') {
        if (!deps.mgmt) return reply(503, { error: 'Email settings need PLEDGES_MANAGEMENT_TOKEN (set by the deploy workflow).' });
        const body = await req.json().catch(() => ({}));
        const patch: Record<string, string> = {};
        for (const [k, api] of Object.entries(SMTP_FIELDS)) {
          const v = body?.[k];
          if (typeof v === 'string' && v.trim()) patch[api] = v.trim();
        }
        if (patch.smtp_port && !/^\d{2,5}$/.test(patch.smtp_port)) return reply(400, { error: 'Port must be a number, e.g. 465 or 587.' });
        if (!Object.keys(patch).length) return reply(400, { error: 'Nothing to save.' });
        await deps.mgmt.patchAuthConfig(patch);
        await deps.store.audit(user!.id, 'update_smtp', patch.smtp_host ?? '');
        return reply(200, { ok: true });
      }

      if (section === 'sms-gateway' && req.method === 'PUT') {
        const body = await req.json().catch(() => ({}));
        const gateway = String(body?.gateway ?? '');
        if (!(SMS_GATEWAYS as readonly string[]).includes(gateway)) return reply(400, { error: 'Choose beem or nextsms.' });
        const at = new Date(deps.now?.() ?? Date.now()).toISOString();
        await deps.store.saveIntegration('sms_gateway', { use: { ...encrypt(deps.key(), gateway), at } }, user!.id);
        await deps.store.audit(user!.id, 'set_sms_gateway', gateway);
        return reply(200, { gateway });
      }

      if (section === 'integrations' && req.method === 'PUT' && provider && !action) {
        const allowed = PROVIDER_FIELDS[provider];
        if (!allowed) return reply(404, { error: 'Unknown provider' });
        const body = await req.json().catch(() => ({}));
        const fields = await deps.store.integration(provider);
        const at = new Date(deps.now?.() ?? Date.now()).toISOString();
        const changed: string[] = [];
        for (const [k, v] of Object.entries(body ?? {})) {
          if (typeof v !== 'string' || !v.trim()) continue;
          // Known keys for the provider, or any extra secret with a plain name (letters, digits, _).
          if (!allowed.includes(k) && !SECRET_NAME.test(k)) return reply(400, { error: `"${k}" is not a valid secret name. Use letters, numbers and _ only, starting with a letter.` });
          if (!(k in fields) && Object.keys(fields).length >= MAX_SECRETS) return reply(400, { error: `A provider can hold at most ${MAX_SECRETS} secrets.` });
          if (v.length > 4096) return reply(400, { error: 'That value is too long.' });
          fields[k] = { ...encrypt(deps.key(), v.trim()), at };
          changed.push(k);
        }
        if (!changed.length) return reply(400, { error: 'Nothing to save.' });
        await deps.store.saveIntegration(provider, fields, user!.id);
        await deps.store.audit(user!.id, 'update_integration', `${provider}: ${changed.join(', ')}`);
        return reply(200, new URL(req.url).searchParams.get('detail') ? detailed(fields) : masked(fields));
      }

      if (section === 'integrations' && req.method === 'DELETE' && provider && action) {
        if (!PROVIDER_FIELDS[provider]) return reply(404, { error: 'Unknown provider' });
        const fields = await deps.store.integration(provider);
        if (!(action in fields)) return reply(404, { error: 'No secret with that name.' });
        delete fields[action];
        await deps.store.saveIntegration(provider, fields, user!.id);
        await deps.store.audit(user!.id, 'remove_integration_secret', `${provider}: ${action}`);
        return reply(200, detailed(fields));
      }

      if (section === 'integrations' && req.method === 'POST' && provider && action === 'test') {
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
