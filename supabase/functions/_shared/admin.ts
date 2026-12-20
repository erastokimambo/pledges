// Super admin API (replaces the /admin/* routes of server/).
//   GET  /admin/integrations                  masked keys for every provider (?detail=1: { mask, updatedAt } per key)
//   PUT  /admin/integrations/:provider        add or update secrets (needs a fresh authenticator code in X-OTP)
//   DELETE /admin/integrations/:provider/:name remove one secret (X-OTP)
//   POST /admin/integrations/:provider/test   send one test message with the saved keys (X-OTP too)
//   GET  /admin/sms-gateway                   { gateway, order, auto, health, ready } (which one sends texts)
//   PUT  /admin/sms-gateway                   { gateway } puts it first, { order } reorders, { auto } turns
//                                             automatic switching on/off (X-OTP)
//   A Send test on an SMS gateway records whether it works; with automatic switching on, a gateway that
//   passes takes over from one in use that has no keys or isn't known to work (see smsRouter.ts).
//   PUT  /admin/users/:id/roles               set platform roles { roles } (X-OTP); owners can't be changed
//   POST /admin/users/invite                  { phone, name, roles, lang } invite staff by SMS (X-OTP): roles now if
//                                             that phone has a confirmed account, else when they sign up with it
//   DELETE /admin/users/invites/:id           cancel an open invite (X-OTP)
//   GET  /admin/2fa                           { enrolled }
//   POST /admin/2fa/setup                     first-time authenticator setup; refused once set up
//   POST /admin/2fa/verify                    check a code (X-OTP) without changing anything
//   GET  /admin/smtp                          email sending settings (never the password)
//   PUT  /admin/smtp                          change them (X-OTP)
// Only the last four characters of a key ever come back to the browser.
import { encrypt, mask, newTotpSecret, verifyTotp, type Box } from './crypto.ts';
import { SMTP_FIELDS, type Mgmt } from './mgmt.ts';
import { authEmailConfig } from './authEmails.mjs';
import { GATEWAY_CARD, gatewayHasKeys, PROVIDER_FIELDS, SECRET_NAME, MAX_SECRETS, SMS_GATEWAYS, providers as defaultProviders, type Send, type SmsGateway } from './providers.ts';
import { gatewayKeys, gatewayName, readState, shouldTakeOver, toTop, writeState } from './smsRouter.ts';
import { cors, json } from './http.ts';
import { serverFailure, type ErrorLog } from './errors.ts';
import { isOwner, isSuperAdminNow, PLATFORM_ROLES, settingsFor, type AuthUser, type Store } from './store.ts';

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
  /** Super admin → Errors: where a failure is recorded under its support reference. */
  logError?: ErrorLog;
  /** Sends one SMS through the gateways in use (smsRouter); for staff invites. */
  sms?: () => { send(msg: { phone: string; body: string }): Promise<unknown>; flush?(): Promise<unknown> };
}

const ROLE_NAME: Record<'sw' | 'en', Record<string, string>> = {
  en: { super_admin: 'Super admin', support: 'Support', finance: 'Finance' },
  sw: { super_admin: 'Msimamizi mkuu', support: 'Huduma kwa wateja', finance: 'Fedha' },
};

/** The invite text: one SMS. granted = they already have an account, so the role works at their next sign-in. */
export function inviteText(o: { name: string; roles: string[]; link: string; lang: 'sw' | 'en'; granted: boolean }): string {
  const first = o.name.trim().split(/\s+/)[0] ?? '';
  const role = o.roles.map((r) => ROLE_NAME[o.lang][r] ?? r).join(o.lang === 'sw' ? ' na ' : ' and ');
  const hi = o.lang === 'sw' ? (first ? `Habari ${first}, ` : 'Habari, ') : (first ? `Hi ${first}, ` : 'Hi, ');
  if (o.lang === 'sw') {
    return o.granted
      ? `${hi}sasa una nafasi ya ${role} kwenye Velaro Events. Ingia kwa namba hii: ${o.link}`
      : `${hi}umealikwa kuwa ${role} kwenye Velaro Events. Jisajili kwa namba hii: ${o.link}`;
  }
  return o.granted
    ? `${hi}you now have ${role} access on Velaro Events. Sign in with this number: ${o.link}`
    : `${hi}you are invited as ${role} on Velaro Events. Sign up with this number: ${o.link}`;
}

/** A phone as +<digits>, 9 to 15 digits; null when it isn't one. The app sends it already normalised (+255…). */
export function cleanPhone(raw: unknown): string | null {
  const d = String(raw ?? '').replace(/[^\d+]/g, '');
  const digits = d.replace(/^\+/, '');
  if (!/^\d{9,15}$/.test(digits)) return null;
  return '+' + (digits.length === 9 ? '255' + digits : digits.startsWith('0') && digits.length === 10 ? '255' + digits.slice(1) : digits);
}

const masked = (fields: Record<string, Box>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, mask(v)]));
/** Like GitHub repository secrets: the value never comes back, only its last four characters and when it was saved. */
const detailed = (fields: Record<string, Box>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { mask: mask(v), updatedAt: v.at ?? null }]));

export function adminHandler(deps: AdminDeps) {
  const providers = deps.providers ?? defaultProviders;
  const now = () => deps.now?.() ?? Date.now();

  /** What the "Send SMS with" panel shows. `ready`: the gateway has its required keys. */
  async function gatewayView() {
    const [state, keys] = await Promise.all([readState(deps.store, deps.key()), gatewayKeys(deps.store, deps.key())]);
    const ready = Object.fromEntries(SMS_GATEWAYS.map((g) => [g, gatewayHasKeys(g, keys[g])]));
    return { gateway: state.order[0], order: state.order, auto: state.auto, health: state.health, ready };
  }

  /**
   * Records a Send test's result. With automatic switching on: a gateway that passes takes over from one in
   * use that has no keys or isn't known to work; if the one in use fails, the next known-working one takes
   * over. Returns the gateway that took over, or null.
   */
  async function afterGatewayTest(g: SmsGateway, error: string | null, by: string): Promise<SmsGateway | null> {
    const state = await readState(deps.store, deps.key());
    const keys = await gatewayKeys(deps.store, deps.key());
    state.health[g] = { ok: !error, at: new Date(now()).toISOString(), ...(error ? { error: error.slice(0, 300) } : {}) };
    let to: SmsGateway | null = null;
    if (!error && shouldTakeOver(state, g, keys)) to = g;
    if (error && state.auto && state.order[0] === g) {
      to = state.order.find((x) => x !== g && gatewayHasKeys(x, keys[x]) && state.health[x]?.ok) ?? null;
    }
    const from = state.order[0];
    await writeState(deps.store, deps.key(), { health: { [g]: state.health[g] }, ...(to ? { order: toTop(state.order, to) } : {}) }, by, now());
    if (to) await deps.store.audit(null, 'auto_switch_sms_gateway', `${gatewayName(from)} → ${gatewayName(to)} (Send test on ${gatewayName(g)} ${error ? 'failed' : 'worked'})`);
    return to;
  }

  return async (req: Request): Promise<Response> => {
    const h = cors(req, deps.origins);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const reply = (status: number, body: unknown) => json(status, body, h);
    let caller: AuthUser | null = null;
    try {
      // Path after the function name: /admin/<section>[/a[/b]]
      const parts = new URL(req.url).pathname.split('/').filter(Boolean);
      const at = parts.findIndex((p) => p === 'integrations' || p === 'smtp' || p === '2fa' || p === 'sms-gateway' || p === 'users');
      if (at < 0) return reply(404, { error: 'Not found' });
      const section = parts[at];
      const [provider, action] = parts.slice(at + 1);

      const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
      const user = token ? await deps.userFor(token) : null;
      caller = user;
      if (!(await isSuperAdminNow(deps.store, user))) return reply(403, { error: 'Super admin only' });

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

      if (section === 'sms-gateway' && req.method === 'GET') return reply(200, await gatewayView());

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
        // Branded sign-in emails: Supabase (free plan) only accepts them once SMTP is set, so apply them now.
        let templates = true;
        try { await deps.mgmt.patchAuthConfig(authEmailConfig()); } catch { templates = false; }
        return reply(200, { ok: true, templates });
      }

      if (section === 'sms-gateway' && req.method === 'PUT') {
        const body = await req.json().catch(() => ({}));
        const state = await readState(deps.store, deps.key());
        const isG = (g: unknown): g is SmsGateway => (SMS_GATEWAYS as readonly unknown[]).includes(g);
        let order: SmsGateway[] | undefined;
        if (body?.order != null) {
          const list = Array.isArray(body.order) ? body.order : [];
          if (!list.every(isG) || new Set(list).size !== list.length || !list.length) return reply(400, { error: 'Order must list beem and/or nextsms once each.' });
          order = [...list, ...state.order.filter((g) => !list.includes(g))];
        } else if (body?.gateway != null) {
          if (!isG(body.gateway)) return reply(400, { error: 'Choose beem or nextsms.' });
          order = toTop(state.order, body.gateway);
        }
        const auto = typeof body?.auto === 'boolean' ? body.auto : undefined;
        if (!order && auto == null) return reply(400, { error: 'Nothing to change.' });
        await writeState(deps.store, deps.key(), { order, auto }, user!.id, deps.now?.());
        if (order) await deps.store.audit(user!.id, 'set_sms_gateway', order.map(gatewayName).join(' → '));
        if (auto != null) await deps.store.audit(user!.id, 'set_sms_auto_switch', auto ? 'on' : 'off');
        return reply(200, await gatewayView());
      }

      // POST /admin/users/invite { phone, name, roles, lang } — staff invite by SMS.
      if (section === 'users' && req.method === 'POST' && provider === 'invite' && !action) {
        if (!deps.store.inviteStaff) return reply(503, { error: 'Invites are not available here.' });
        const body = await req.json().catch(() => ({}));
        const phone = cleanPhone(body?.phone);
        if (!phone) return reply(400, { error: 'Enter a phone number.', field: 'phone' });
        const name = String(body?.name ?? '').trim().slice(0, 80);
        const roles: string[] = Array.isArray(body?.roles) ? [...new Set<string>(body.roles.map(String))] : [];
        if (!roles.length || roles.some((r) => !(PLATFORM_ROLES as readonly string[]).includes(r))) {
          return reply(400, { error: `Pick at least one role: ${PLATFORM_ROLES.join(', ')}.`, field: 'roles' });
        }
        const out = await deps.store.inviteStaff(phone, name, roles, user!.id);
        await deps.store.audit(user!.id, out.status === 'granted' ? 'set_roles' : 'staff_invite', `${phone}: ${roles.join(', ')}`);
        const lang = body?.lang === 'en' ? 'en' : 'sw';
        const origin = h['Access-Control-Allow-Origin'] || 'https://pledges-8xs.pages.dev';
        let smsError: string | null = null;
        try {
          if (!deps.sms) throw new Error('SMS sending is not set up.');
          const router = deps.sms();
          await router.send({ phone, body: inviteText({ name, roles, link: `${origin}/login`, lang, granted: out.status === 'granted' }) });
          await router.flush?.();
        } catch (e) {
          smsError = String((e as Error)?.message ?? e);
        }
        return reply(200, { ...out, phone, sms: !smsError, smsError });
      }

      // DELETE /admin/users/invites/:id — cancel an invite nobody has used yet.
      if (section === 'users' && req.method === 'DELETE' && provider === 'invites' && action) {
        if (!deps.store.cancelInvite) return reply(503, { error: 'Invites are not available here.' });
        if (!(await deps.store.cancelInvite(action))) return reply(404, { error: 'No open invite with that id.' });
        await deps.store.audit(user!.id, 'staff_invite.cancelled', action);
        return reply(200, { ok: true });
      }

      // PUT /admin/users/:id/roles { roles: [...] } — platform roles; owners always stay super admin.
      if (section === 'users' && req.method === 'PUT' && provider && action === 'roles') {
        if (!deps.store.setPlatformRoles || !deps.store.userById) return reply(503, { error: 'Roles are not available here.' });
        const body = await req.json().catch(() => ({}));
        const roles: string[] | null = Array.isArray(body?.roles) ? [...new Set<string>(body.roles.map(String))] : null;
        if (!roles || roles.some((r) => !(PLATFORM_ROLES as readonly string[]).includes(r))) {
          return reply(400, { error: `Roles must be some of: ${PLATFORM_ROLES.join(', ')}.` });
        }
        const target = await deps.store.userById(provider);
        if (!target) return reply(404, { error: 'No account with that id.' });
        if (isOwner(target)) return reply(409, { error: 'This is an owner account: it is always super admin.' });
        await deps.store.setPlatformRoles(provider, roles, user!.id);
        await deps.store.audit(user!.id, 'set_roles', `${target.email ?? provider}: ${roles.join(', ') || 'none'}`);
        return reply(200, { roles });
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
        const gateway = (Object.entries(GATEWAY_CARD).find(([, card]) => card === provider)?.[0] ?? null) as SmsGateway | null;
        let error: string | null = null;
        try {
          await send(await settingsFor(deps.store, deps.key(), provider), { phone, body: 'Pledges test message. Ujumbe wa majaribio.' });
        } catch (e) {
          error = String((e as Error)?.message ?? e);
        }
        const switched = gateway ? await afterGatewayTest(gateway, error, user!.id) : null;
        if (error) return reply(502, { error, switched });
        await deps.store.audit(user!.id, 'test_integration', provider);
        return reply(200, { ok: true, switched });
      }
      return reply(404, { error: 'Not found' });
    } catch (e) {
      const path = new URL(req.url).pathname.replace(/^.*?\/admin\//, '/admin/');
      const ref = await serverFailure(deps.logError, e, `${req.method} ${path}`, 'Super admin request failed', caller?.id);
      return reply(500, { error: 'Server error', ref });
    }
  };
}
