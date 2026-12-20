import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import { base32Decode, decrypt, encrypt, newTotpSecret, totp, verifyTotp, type Box } from '../_shared/crypto.ts';
import { mgmtFor, projectRef, type Mgmt } from '../_shared/mgmt.ts';
import { authEmailConfig } from '../_shared/authEmails.mjs';
import { sms, nextsms, toMsisdn, hasKeys, type Send } from '../_shared/providers.ts';
import { channelSettings } from '../_shared/store.ts';
import { readState, smsRouter } from '../_shared/smsRouter.ts';
import { Refused, isRefused } from '../_shared/providers.ts';
import { adminHandler } from '../_shared/admin.ts';
import { smsHookHandler, smsText } from '../_shared/smsHook.ts';
import type { AuthUser, Store } from '../_shared/store.ts';

const KEY = new Uint8Array(32).fill(7);
const SECRET = 'JBSWY3DPEHPK3PXP';
const ADMIN: AuthUser = { id: 'admin-1', email: 'Kimambo.Erasto@gmail.com', email_confirmed_at: '2026-12-01T00:00:00Z' };
const ORIGIN = 'https://pledges-8xs.pages.dev';

Deno.test('keys encrypt and decrypt, and only the last four characters show', () => {
  const box = encrypt(KEY, 'super-secret-1234');
  assertEquals(box.last4, '1234');
  assert(!JSON.stringify(box).includes('super-secret'));
  assertEquals(decrypt(KEY, box), 'super-secret-1234');
});

Deno.test('TOTP matches RFC 6238 (SHA-1 vector) and allows one step of drift', () => {
  // RFC 6238 test secret "12345678901234567890" in base32, T = 59s -> 94287082 (last 6 digits 287082)
  const rfc = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assertEquals(totp(rfc, 59_000), '287082');
  const t = 1_765_000_000_000;
  assert(verifyTotp(SECRET, totp(SECRET, t - 30_000), t));
  assert(!verifyTotp(SECRET, totp(SECRET, t - 90_000), t));
  assert(!verifyTotp(SECRET, 'abc123', t));
});

Deno.test('Beem SMS request: Velaro Events sender, msisdn, basic auth; errors surface', async () => {
  let sent: { url: string; init: RequestInit } | null = null;
  const ok = ((url: string, init: RequestInit) => { sent = { url, init }; return Promise.resolve(new Response(JSON.stringify({ successful: true, code: 100 }))); }) as unknown as typeof fetch;
  await sms({ apiKey: 'k', secretKey: 's' }, { phone: '0712 345 678', body: 'Habari' }, ok);
  const body = JSON.parse(String(sent!.init.body));
  assertEquals(sent!.url, 'https://apisms.beem.africa/v1/send');
  assertEquals(body.source_addr, 'Velaro Events');
  assertEquals(body.recipients[0].dest_addr, '255712345678');
  assertEquals((sent!.init.headers as Record<string, string>).Authorization, 'Basic ' + btoa('k:s'));
  const bad = (() => Promise.resolve(new Response(JSON.stringify({ successful: false, code: 111, message: 'Invalid Sender Id' }), { status: 200 }))) as unknown as typeof fetch;
  let err = '';
  try { await sms({ apiKey: 'k', secretKey: 's' }, { phone: '+255712345678', body: 'x' }, bad); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /code 111: Invalid Sender Id/);
  assertEquals(toMsisdn('+255 754 000 111'), '255754000111');
  assert(hasKeys('sms', { apiKey: 'a', secretKey: 'b' }) && !hasKeys('sms', { apiKey: 'a' }));
});

function memoryStore(init: Record<string, Record<string, Box>> = {}) {
  const data = structuredClone(init);
  const audits: string[] = [];
  const store: Store = {
    integration: (p) => Promise.resolve(structuredClone(data[p] ?? {})),
    allIntegrations: () => Promise.resolve(structuredClone(data)),
    saveIntegration: (p, f) => { data[p] = structuredClone(f); return Promise.resolve(); },
    totpSecret: (id) => Promise.resolve(id === ADMIN.id ? SECRET : null),
    audit: (_a, action, target) => { audits.push(`${action}:${target}`); return Promise.resolve(); },
  };
  return { store, data, audits };
}

function handler(store: Store, users: Record<string, AuthUser>, providers?: Record<string, Send>, now = 1_765_000_000_000, mgmt: Mgmt | null = null) {
  return adminHandler({ store, key: () => KEY, userFor: (t) => Promise.resolve(users[t] ?? null), origins: [ORIGIN], providers, now: () => now, mgmt });
}

const req = (method: string, path: string, opts: { token?: string; otp?: string; body?: unknown } = {}) =>
  new Request(`https://x.supabase.co/functions/v1/admin${path}`, {
    method,
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.otp ? { 'X-OTP': opts.otp } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

Deno.test('admin: only confirmed super admins; CORS for the app', async () => {
  const { store } = memoryStore();
  const users = { a: ADMIN, n: { id: 'n', email: 'someone@example.com', email_confirmed_at: 'x' }, u: { ...ADMIN, id: 'u', email_confirmed_at: null } };
  const h = handler(store, users);
  assertEquals((await h(req('GET', '/admin/integrations'))).status, 403);
  assertEquals((await h(req('GET', '/admin/integrations', { token: 'n' }))).status, 403);
  assertEquals((await h(req('GET', '/admin/integrations', { token: 'u' }))).status, 403, 'unconfirmed admin email');
  const ok = await h(req('GET', '/admin/integrations', { token: 'a' }));
  assertEquals(ok.status, 200);
  assertEquals(ok.headers.get('access-control-allow-origin'), ORIGIN);
  const pre = await h(new Request('https://x/functions/v1/admin/admin/integrations', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }));
  assertEquals(pre.status, 204);
  assertEquals(pre.headers.get('access-control-allow-origin'), null);
});

Deno.test('admin: saving keys needs a fresh code, stores them encrypted, returns them masked', async () => {
  const { store, data, audits } = memoryStore();
  const now = 1_765_000_000_000;
  const h = handler(store, { a: ADMIN }, undefined, now);
  assertEquals((await h(req('PUT', '/admin/integrations/sms', { token: 'a', body: { apiKey: 'abcd9999' } }))).status, 401);
  assertEquals((await h(req('PUT', '/admin/integrations/sms', { token: 'a', otp: '000000', body: { apiKey: 'abcd9999' } }))).status, 401);
  const res = await h(req('PUT', '/admin/integrations/sms', { token: 'a', otp: totp(SECRET, now), body: { apiKey: ' abcd9999 ', secretKey: 'zz5678' } }));
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { apiKey: '••••9999', secretKey: '••••5678' });
  assertEquals(decrypt(KEY, data.sms.apiKey), 'abcd9999');
  assertEquals(data.sms.apiKey.at, new Date(now).toISOString());
  assertEquals(audits, ['update_integration:sms: apiKey, secretKey']);
  // A badly named extra secret is refused, nothing is saved.
  const bad = await h(req('PUT', '/admin/integrations/sms', { token: 'a', otp: totp(SECRET, now), body: { 'bad name!': 'x', senderId: 'Velaro Events' } }));
  assertEquals(bad.status, 400);
  assertEquals(data.sms.senderId, undefined);
  assertEquals((await h(req('PUT', '/admin/integrations/sms', { token: 'a', otp: totp(SECRET, now), body: { apiKey: '  ' } }))).status, 400);
  assertEquals((await h(req('PUT', '/admin/integrations/nope', { token: 'a', otp: totp(SECRET, now), body: {} }))).status, 404);
  const list = await (await h(req('GET', '/admin/integrations', { token: 'a' }))).json();
  assertEquals(list, { sms: { apiKey: '••••9999', secretKey: '••••5678' } });
});

Deno.test('admin: secrets work like GitHub secrets: add by name, list with time, remove', async () => {
  const old = encrypt(KEY, 'k1'); // saved before times were kept
  const { store, data, audits } = memoryStore({ sms: { apiKey: old } });
  const now = 1_765_000_000_000;
  const h = handler(store, { a: ADMIN }, undefined, now);
  const put = await h(req('PUT', '/admin/integrations/sms?detail=1', { token: 'a', otp: totp(SECRET, now), body: { CALLBACK_TOKEN: 'cb-4321' } }));
  assertEquals(put.status, 200);
  const at = new Date(now).toISOString();
  assertEquals(await put.json(), { apiKey: { mask: '••••k1', updatedAt: null }, CALLBACK_TOKEN: { mask: '••••4321', updatedAt: at } });
  const list = await (await h(req('GET', '/admin/integrations?detail=1', { token: 'a' }))).json();
  assertEquals(list.sms.CALLBACK_TOKEN, { mask: '••••4321', updatedAt: at });
  // Removing needs a code, and only touches that one secret.
  assertEquals((await h(req('DELETE', '/admin/integrations/sms/CALLBACK_TOKEN', { token: 'a' }))).status, 401);
  assertEquals((await h(req('DELETE', '/admin/integrations/sms/NOPE', { token: 'a', otp: totp(SECRET, now) }))).status, 404);
  assertEquals((await h(req('DELETE', '/admin/integrations/nope/x', { token: 'a', otp: totp(SECRET, now) }))).status, 404);
  const del = await h(req('DELETE', '/admin/integrations/sms/CALLBACK_TOKEN', { token: 'a', otp: totp(SECRET, now) }));
  assertEquals(del.status, 200);
  assertEquals(Object.keys(data.sms), ['apiKey']);
  assertEquals(audits, ['update_integration:sms: CALLBACK_TOKEN', 'remove_integration_secret:sms: CALLBACK_TOKEN']);
});

Deno.test('NextSMS request: bearer token, exact sender, msisdn; rejected numbers fail', async () => {
  let sent: { url: string; init: RequestInit } | null = null;
  const ok = ((url: string, init: RequestInit) => { sent = { url, init }; return Promise.resolve(new Response(JSON.stringify({ messages: [{ to: '255712345678', status: { groupName: 'PENDING', name: 'ENROUTE (SENT)' }, messageId: 1 }] }))); }) as unknown as typeof fetch;
  await nextsms({ apiToken: 'tok', senderId: 'Velaro Events' }, { phone: '0712 345 678', body: 'Habari' }, ok);
  assertEquals(sent!.url, 'https://messaging-service.co.tz/api/sms/v2/text/single');
  assertEquals((sent!.init.headers as Record<string, string>).Authorization, 'Bearer tok');
  assertEquals(JSON.parse(String(sent!.init.body)), { from: 'Velaro Events', to: '255712345678', text: 'Habari' });
  // The sms channel routes by gateway.
  sent = null;
  await sms({ gateway: 'nextsms', apiToken: 'tok', senderId: 'Velaro Events' }, { phone: '0712345678', body: 'x' }, ok);
  assertEquals(sent!.url, 'https://messaging-service.co.tz/api/sms/v2/text/single');
  const rejected = (() => Promise.resolve(new Response(JSON.stringify({ messages: [{ to: '255712345678', status: { groupName: 'REJECTED', description: 'Invalid sender id' } }] })))) as unknown as typeof fetch;
  let err = '';
  try { await nextsms({ apiToken: 'tok', senderId: 'X' }, { phone: '0712345678', body: 'x' }, rejected); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /NextSMS 200: Invalid sender id/);
  const unauth = (() => Promise.resolve(new Response(JSON.stringify({ success: false, status: 401, message: 'Not Authorized, Customer Error' }), { status: 401 }))) as unknown as typeof fetch;
  try { await nextsms({ apiToken: 'bad', senderId: 'X' }, { phone: '0712345678', body: 'x' }, unauth); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /NextSMS 401: Not Authorized/);
  assert(hasKeys('sms', { gateway: 'nextsms', apiToken: 'a', senderId: 'b' }) && !hasKeys('sms', { gateway: 'nextsms', apiKey: 'a', secretKey: 'b' }));
});

Deno.test('admin: choose the SMS gateway (code needed); the sms channel then uses its keys', async () => {
  const { store, audits } = memoryStore({ sms: { apiKey: encrypt(KEY, 'beem-k'), secretKey: encrypt(KEY, 'beem-s') }, nextsms: { apiToken: encrypt(KEY, 'tok'), senderId: encrypt(KEY, 'Velaro Events') } });
  const now = 1_765_000_000_000;
  const h = handler(store, { a: ADMIN }, undefined, now);
  assertEquals(await (await h(req('GET', '/admin/sms-gateway', { token: 'a' }))).json(),
    { gateway: 'beem', order: ['beem', 'nextsms'], auto: true, health: {}, ready: { beem: true, nextsms: true } });
  assertEquals((await channelSettings(store, KEY, 'sms')).apiKey, 'beem-k');
  assertEquals((await h(req('PUT', '/admin/sms-gateway', { token: 'a', body: { gateway: 'nextsms' } }))).status, 401);
  assertEquals((await h(req('PUT', '/admin/sms-gateway', { token: 'a', otp: totp(SECRET, now), body: { gateway: 'other' } }))).status, 400);
  assertEquals((await h(req('PUT', '/admin/sms-gateway', { token: 'a', otp: totp(SECRET, now), body: { gateway: 'nextsms' } }))).status, 200);
  assertEquals((await (await h(req('GET', '/admin/sms-gateway', { token: 'a' }))).json()).order, ['nextsms', 'beem']);
  assertEquals(await channelSettings(store, KEY, 'sms'), { apiToken: 'tok', senderId: 'Velaro Events', gateway: 'nextsms' });
  // The choice is not listed as a provider.
  const list = await (await h(req('GET', '/admin/integrations', { token: 'a' }))).json();
  assertEquals(Object.keys(list).sort(), ['nextsms', 'sms']);
  // Reorder and turn automatic switching off.
  assertEquals((await h(req('PUT', '/admin/sms-gateway', { token: 'a', otp: totp(SECRET, now), body: { order: ['beem', 'beem'] } }))).status, 400);
  const r = await (await h(req('PUT', '/admin/sms-gateway', { token: 'a', otp: totp(SECRET, now), body: { order: ['beem'], auto: false } }))).json();
  assertEquals([r.gateway, r.order, r.auto], ['beem', ['beem', 'nextsms'], false]);
  assertEquals(audits, ['set_sms_gateway:NextSMS → Beem', 'set_sms_gateway:Beem → NextSMS', 'set_sms_auto_switch:off']);
});

Deno.test('admin: Send test uses the saved keys', async () => {
  const { store } = memoryStore({ sms: { apiKey: encrypt(KEY, 'k1'), secretKey: encrypt(KEY, 's1') } });
  const now = 1_765_000_000_000;
  const seen: unknown[] = [];
  const h = handler(store, { a: ADMIN }, { sms: (s, m) => { seen.push([s, m]); return Promise.resolve(); } }, now);
  const res = await h(req('POST', '/admin/integrations/sms/test', { token: 'a', otp: totp(SECRET, now), body: { phone: '0712345678' } }));
  assertEquals(res.status, 200);
  assertEquals(seen, [[{ apiKey: 'k1', secretKey: 's1' }, { phone: '0712345678', body: 'Pledges test message. Ujumbe wa majaribio.' }]]);
  const failing = handler(store, { a: ADMIN }, { sms: () => Promise.reject(new Error('Beem SMS 401')) }, now);
  const r2 = await failing(req('POST', '/admin/integrations/sms/test', { token: 'a', otp: totp(SECRET, now), body: { phone: '0712345678' } }));
  assertEquals(r2.status, 502);
  assertEquals((await r2.json()).error, 'Beem SMS 401');
});

Deno.test('SMS hook: signed requests only; texts the code with the autofill line', async () => {
  const sent: { phone: string; body: string }[] = [];
  const h = smsHookHandler({
    verify: (p, headers) => { if (headers['webhook-signature'] !== 'good') throw new Error('bad'); return JSON.parse(p); },
    settings: () => Promise.resolve({ apiKey: 'k', secretKey: 's' }),
    send: (_s, m) => { sent.push(m); return Promise.resolve(); },
    host: 'pledges-8xs.pages.dev',
  });
  const body = JSON.stringify({ user: { phone: '255712345678' }, sms: { otp: '123456' } });
  assertEquals((await h(new Request('https://x', { method: 'POST', body, headers: { 'webhook-signature': 'bad' } }))).status, 401);
  const ok = await h(new Request('https://x', { method: 'POST', body, headers: { 'webhook-signature': 'good' } }));
  assertEquals(ok.status, 200);
  assertEquals(sent, [{ phone: '255712345678', body: smsText('123456', 'pledges-8xs.pages.dev') }]);
  assert(sent[0].body.endsWith('\n\n@pledges-8xs.pages.dev #123456'));

  const down = smsHookHandler({ verify: (p) => JSON.parse(p), settings: () => Promise.resolve({}), send: () => Promise.reject(new Error('no keys')) });
  const r = await down(new Request('https://x', { method: 'POST', body }));
  assertEquals(r.status, 502);
  assertEquals((await r.json()).error.http_code, 502);
});

Deno.test('new authenticator secrets are 32 base32 characters (160 bits)', () => {
  const s = newTotpSecret();
  assertMatch(s, /^[A-Z2-7]{32}$/);
  assertEquals(base32Decode(s).length, 20);
});

Deno.test('admin 2FA: first-time setup only, for super admins', async () => {
  const secrets: Record<string, string> = {};
  const { store } = memoryStore();
  store.totpSecret = (id) => Promise.resolve(secrets[id] ?? null);
  store.addTotpSecret = (id, s) => { if (secrets[id]) return Promise.resolve(false); secrets[id] = s; return Promise.resolve(true); };
  const other: AuthUser = { id: 'x', email: 'x@example.com', email_confirmed_at: 'y' };
  const h = handler(store, { a: ADMIN, x: other });
  assertEquals((await h(req('POST', '/admin/2fa/setup', { token: 'x' }))).status, 403);
  assertEquals(await (await h(req('GET', '/admin/2fa', { token: 'a' }))).json(), { enrolled: false });
  const res = await h(req('POST', '/admin/2fa/setup', { token: 'a' }));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(secrets[ADMIN.id], body.secret);
  assertEquals(body.otpauth, `otpauth://totp/Pledges%3Akimambo.erasto%40gmail.com?secret=${body.secret}&issuer=Pledges`);
  assertEquals((await h(req('POST', '/admin/2fa/setup', { token: 'a' }))).status, 409, 'cannot replace an existing authenticator');
  assertEquals(secrets[ADMIN.id], body.secret);
  assertEquals(await (await h(req('GET', '/admin/2fa', { token: 'a' }))).json(), { enrolled: true });
});

Deno.test('admin 2FA verify: checks a code, changes nothing', async () => {
  const { store, audits } = memoryStore();
  const now = 1_765_000_000_000;
  const h = handler(store, { a: ADMIN }, undefined, now);
  assertEquals((await h(req('POST', '/admin/2fa/verify', { token: 'a', otp: '000000' }))).status, 401);
  assertEquals((await h(req('POST', '/admin/2fa/verify', { token: 'a', otp: totp(SECRET, now) }))).status, 200);
  assertEquals(audits, []);
});

Deno.test('admin SMTP: read without the password, save with a fresh code', async () => {
  const { store, audits } = memoryStore();
  const now = 1_765_000_000_000;
  const patches: Record<string, unknown>[] = [];
  const mgmt: Mgmt = {
    getAuthConfig: () => Promise.resolve({ smtp_host: 'smtp.hostinger.com', smtp_port: '465', smtp_user: 'no-reply@x.tz', smtp_pass: 'secret', smtp_admin_email: 'no-reply@x.tz', smtp_sender_name: 'Pledges' }),
    patchAuthConfig: (b) => { patches.push(b); return Promise.resolve(); },
  };
  const h = handler(store, { a: ADMIN }, undefined, now, mgmt);
  const got = await (await h(req('GET', '/admin/smtp', { token: 'a' }))).json();
  assertEquals(got, { host: 'smtp.hostinger.com', port: '465', user: 'no-reply@x.tz', adminEmail: 'no-reply@x.tz', senderName: 'Pledges', set: true });
  assertEquals((await h(req('PUT', '/admin/smtp', { token: 'a', body: { host: 'h' } }))).status, 401);
  assertEquals((await h(req('PUT', '/admin/smtp', { token: 'a', otp: totp(SECRET, now), body: { port: 'abc' } }))).status, 400);
  const ok = await h(req('PUT', '/admin/smtp', { token: 'a', otp: totp(SECRET, now), body: { host: ' smtp.x ', port: '587', pass: 'p', bogus: 'z', user: '' } }));
  assertEquals(ok.status, 200);
  assertEquals(await ok.json(), { ok: true, templates: true });
  assertEquals(patches, [{ smtp_host: 'smtp.x', smtp_port: '587', smtp_pass: 'p' }, authEmailConfig()]);
  assertEquals(audits, ['update_smtp:smtp.x']);
  const none = handler(store, { a: ADMIN });
  assertEquals((await none(req('GET', '/admin/smtp', { token: 'a' }))).status, 503);
});

Deno.test('sign-in emails: every Supabase kind, bilingual, branded, with its link or code', () => {
  const cfg = authEmailConfig() as Record<string, string>;
  const kinds = ['confirmation', 'recovery', 'magic_link', 'email_change', 'invite', 'reauthentication'];
  assertEquals(Object.keys(cfg).sort(), kinds.flatMap((k) => [`mailer_subjects_${k}`, `mailer_templates_${k}_content`]).sort());
  for (const k of kinds) {
    const html = cfg[`mailer_templates_${k}_content`];
    assertMatch(cfg[`mailer_subjects_${k}`], / · /);
    assertMatch(html, /Kiswahili[\s\S]*English/);
    assertMatch(html, /#0B4F3E/);
    assertMatch(html, /\{\{ \.SiteURL \}\}\/brand\/email-logo\.png/);
    assertMatch(html, k === 'reauthentication' || k === 'magic_link' ? /\{\{ \.Token \}\}/ : /href="\{\{ \.ConfirmationURL \}\}"/);
    if (k === 'email_change') assertMatch(html, /\{\{ \.NewEmail \}\}/);
    assertEquals(/supabase/i.test(html), false);
  }
});

Deno.test('Management API client: project ref, auth header, errors', async () => {
  assertEquals(projectRef('https://zxxhsiklfjsgodenpgqu.supabase.co'), 'zxxhsiklfjsgodenpgqu');
  assertEquals(mgmtFor(undefined, 'r'), null);
  const calls: [string, RequestInit][] = [];
  const f = ((u: string, i: RequestInit) => { calls.push([u, i]); return Promise.resolve(new Response('{}', { status: i?.method === 'PATCH' ? 400 : 200 })); }) as unknown as typeof fetch;
  const m = mgmtFor('tok', 'ref1', f)!;
  await m.getAuthConfig();
  assertEquals(calls[0][0], 'https://api.supabase.com/v1/projects/ref1/config/auth');
  assertEquals((calls[0][1].headers as Record<string, string>).Authorization, 'Bearer tok');
  let err = '';
  try { await m.patchAuthConfig({ smtp_host: 'h' }); } catch (e) { err = (e as Error).message; }
  assertMatch(err, /Supabase settings 400/);
});

// ---------------------------------------------------------------- automatic gateway choice and failover

const BOTH = () => ({ sms: { apiKey: encrypt(KEY, 'beem-k'), secretKey: encrypt(KEY, 'beem-s') }, nextsms: { apiToken: encrypt(KEY, 'tok'), senderId: encrypt(KEY, 'Velaro Events') } });
const reply = (status: number, body: unknown) => (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;

Deno.test('gateway errors: refusals are retryable elsewhere, unclear answers are not', async () => {
  const errOf = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e; } };
  assert(isRefused(await errOf(sms({ apiKey: 'k', secretKey: 's' }, { phone: '0712345678', body: 'x' }, reply(401, { code: 120, message: 'Invalid api_key or secret_key' })))));
  assert(isRefused(await errOf(nextsms({ apiToken: 't' }, { phone: '0712345678', body: 'x' }))), 'missing keys');
  assert(!isRefused(await errOf(sms({ apiKey: 'k', secretKey: 's' }, { phone: '0712345678', body: 'x' }, reply(502, {})))), '5xx may have sent');
  const down = (() => Promise.reject(new TypeError('connection reset'))) as unknown as typeof fetch;
  assert(!isRefused(await errOf(nextsms({ apiToken: 't', senderId: 'M' }, { phone: '0712345678', body: 'x' }, down))), 'dropped connection');
});

Deno.test('sms router: in-use gateway refuses -> next one sends and takes over (audited, once)', async () => {
  const { store, audits } = memoryStore(BOTH());
  const calls: string[] = [];
  const send = {
    beem: () => { calls.push('beem'); return Promise.reject(new Refused('Beem SMS 401 code 120')); },
    nextsms: () => { calls.push('nextsms'); return Promise.resolve(); },
  };
  const r = smsRouter({ store, key: KEY, send, now: () => 1_765_000_000_000 });
  assertEquals(await r.send({ phone: '0712345678', body: 'a' }), { gateway: 'nextsms' });
  assertEquals(await r.send({ phone: '0712345678', body: 'b' }), { gateway: 'nextsms' });
  await r.flush();
  assertEquals(calls, ['beem', 'nextsms', 'nextsms'], 'second text goes straight to the new first gateway');
  const st = await readState(store, KEY);
  assertEquals(st.order, ['nextsms', 'beem']);
  assertEquals([st.health.beem?.ok, st.health.nextsms?.ok], [false, true]);
  assertEquals(audits, ['auto_switch_sms_gateway:Beem → NextSMS (Beem SMS 401 code 120)']);
});

Deno.test('sms router: an unclear failure is never resent through another gateway', async () => {
  const { store, audits } = memoryStore(BOTH());
  const calls: string[] = [];
  const send = {
    beem: () => { calls.push('beem'); return Promise.reject(new Error('signal timed out')); },
    nextsms: () => { calls.push('nextsms'); return Promise.resolve(); },
  };
  const r = smsRouter({ store, key: KEY, send });
  let err = '';
  try { await r.send({ phone: '0712345678', body: 'a' }); } catch (e) { err = (e as Error).message; }
  await r.flush();
  assertEquals([calls, err], [['beem'], 'signal timed out']);
  assertEquals((await readState(store, KEY)).order, ['beem', 'nextsms']);
  assertEquals(audits, []);
});

Deno.test('sms router: automatic switching off = only the chosen gateway; no keys = next one', async () => {
  const off = memoryStore({ ...BOTH(), sms_gateway: { auto: encrypt(KEY, 'off') } });
  const calls: string[] = [];
  const send = { beem: () => { calls.push('beem'); return Promise.reject(new Refused('no')); }, nextsms: () => { calls.push('nextsms'); return Promise.resolve(); } };
  let err = '';
  try { await smsRouter({ store: off.store, key: KEY, send }).send({ phone: '0712345678', body: 'a' }); } catch (e) { err = (e as Error).message; }
  assertEquals([calls, err], [['beem'], 'no']);
  // Beem has no keys at all: NextSMS sends without Beem being called.
  const only = memoryStore({ nextsms: BOTH().nextsms });
  calls.length = 0;
  assertEquals(await smsRouter({ store: only.store, key: KEY, send }).send({ phone: '0712345678', body: 'a' }), { gateway: 'nextsms' });
  assertEquals(calls, ['nextsms']);
  const none = memoryStore({});
  assertEquals(await smsRouter({ store: none.store, key: KEY, send }).canSend(), false);
});

Deno.test('admin: a passing Send test takes over from an unproven gateway; a failing one hands over', async () => {
  const { store, audits } = memoryStore(BOTH());
  const now = 1_765_000_000_000;
  let beemOk = false;
  const providers: Record<string, Send> = {
    sms: () => beemOk ? Promise.resolve() : Promise.reject(new Refused('Beem SMS 401 code 120')),
    nextsms: () => Promise.resolve(),
  };
  const h = handler(store, { a: ADMIN }, providers, now);
  const test = (p: string) => h(req('POST', `/admin/integrations/${p}/test`, { token: 'a', otp: totp(SECRET, now), body: { phone: '0712345678' } }));
  // NextSMS works and Beem (in use) has never been seen working: NextSMS takes over.
  assertEquals(await (await test('nextsms')).json(), { ok: true, switched: 'nextsms' });
  assertEquals((await readState(store, KEY)).order, ['nextsms', 'beem']);
  // Beem test fails: nothing changes (it is not in use).
  const bad = await test('sms');
  assertEquals([bad.status, (await bad.json()).switched], [502, null]);
  // Beem now works, but NextSMS in use is known to work: no switch.
  beemOk = true;
  assertEquals((await (await test('sms')).json()).switched, null);
  assertEquals(audits.filter((a) => a.startsWith('auto_switch')), ['auto_switch_sms_gateway:Beem → NextSMS (Send test on NextSMS worked)']);
  const g = await (await h(req('GET', '/admin/sms-gateway', { token: 'a' }))).json();
  assertEquals([g.health.beem.ok, g.health.nextsms.ok], [true, true]);
});

Deno.test('admin users: super admins set platform roles with a code; owners stay super admin', async () => {
  const { store, audits } = memoryStore();
  const roles: Record<string, string[]> = { 'sa-2': ['super_admin'], 'sup-1': ['support'] };
  const accounts: Record<string, AuthUser> = {
    [ADMIN.id]: ADMIN,
    'sa-2': { id: 'sa-2', email: null, phone_confirmed_at: '2026-12-01T00:00:00Z' },
    'sup-1': { id: 'sup-1', email: 'sup@example.com', email_confirmed_at: '2026-12-01T00:00:00Z' },
    'u-3': { id: 'u-3', email: 'u3@example.com', email_confirmed_at: '2026-12-01T00:00:00Z' },
  };
  store.platformRoles = (id) => Promise.resolve(roles[id] ?? []);
  store.setPlatformRoles = (id, r) => { roles[id] = r; return Promise.resolve(); };
  store.userById = (id) => Promise.resolve(accounts[id] ?? null);
  store.totpSecret = () => Promise.resolve(SECRET);
  const now = 1_765_000_000_000;
  const h = handler(store, { a: ADMIN, s: accounts['sa-2'], p: accounts['sup-1'] }, undefined, now);
  const put = (token: string, id: string, body: unknown, otp = totp(SECRET, now)) => h(req('PUT', `/admin/users/${id}/roles`, { token, otp, body }));

  assertEquals((await put('p', 'u-3', { roles: ['finance'] })).status, 403, 'support cannot change roles');
  assertEquals((await put('a', 'u-3', { roles: ['finance'] }, '000000')).status, 401, 'needs a code');
  assertEquals((await put('a', 'u-3', { roles: ['boss'] })).status, 400);
  assertEquals((await put('a', 'nope', { roles: ['finance'] })).status, 404);
  assertEquals((await put('s', ADMIN.id, { roles: [] })).status, 409, 'owner stays super admin');
  const ok = await put('s', 'u-3', { roles: ['finance', 'support', 'finance'] });
  assertEquals(ok.status, 200, 'super admin by role can set roles');
  assertEquals(roles['u-3'], ['finance', 'support']);
  assertEquals((await put('a', 'u-3', { roles: [] })).status, 200);
  assertEquals(roles['u-3'], []);
  assertEquals(audits, ['set_roles:u3@example.com: finance, support', 'set_roles:u3@example.com: none']);
  // A support role does not open the admin API (keys etc.).
  assertEquals((await h(req('GET', '/admin/integrations', { token: 'p' }))).status, 403);
  assertEquals((await h(req('GET', '/admin/integrations', { token: 's' }))).status, 200);
});

Deno.test('admin users: invite staff by phone sends one SMS; existing accounts get the roles now', async () => {
  const { store, audits } = memoryStore();
  store.totpSecret = () => Promise.resolve(SECRET);
  const invites: Record<string, { phone: string; roles: string[] }> = {};
  store.inviteStaff = (phone, _name, roles) => {
    if (phone.endsWith('754000111')) return Promise.resolve({ status: 'granted' as const, userId: 'u-9', inviteId: null });
    invites['inv-1'] = { phone, roles };
    return Promise.resolve({ status: 'invited' as const, userId: null, inviteId: 'inv-1' });
  };
  store.cancelInvite = (id) => Promise.resolve(id in invites && delete invites[id]);
  const texts: { phone: string; body: string }[] = [];
  const now = 1_765_000_000_000;
  const h = adminHandler({
    store, key: () => KEY, userFor: (t) => Promise.resolve(t === 'a' ? ADMIN : null), origins: [ORIGIN], now: () => now,
    sms: () => ({ send: (m) => { texts.push(m); return Promise.resolve(); } }),
  });
  const post = (body: unknown, otp = totp(SECRET, now)) => h(req('POST', '/admin/users/invite', { token: 'a', otp, body }));

  assertEquals((await post({ phone: '0712345678', roles: ['support'] }, '000000')).status, 401, 'needs a code');
  assertEquals((await post({ phone: '12', roles: ['support'] })).status, 400);
  assertEquals((await post({ phone: '0712345678', roles: [] })).status, 400);
  assertEquals((await post({ phone: '0712345678', roles: ['boss'] })).status, 400);

  const res = await post({ phone: '0712 345 678', name: 'Asha Juma', roles: ['support', 'support'], lang: 'sw' });
  assertEquals(res.status, 200);
  const out = await res.json();
  assertEquals([out.status, out.phone, out.sms], ['invited', '+255712345678', true]);
  assertEquals(invites['inv-1'], { phone: '+255712345678', roles: ['support'] });
  assertEquals(texts[0].phone, '+255712345678');
  assertMatch(texts[0].body, /^Habari Asha, umealikwa kuwa Huduma kwa wateja kwenye Velaro Events\. Jisajili kwa namba hii: https:\/\/.+\/login$/);
  assert(texts[0].body.length <= 160);

  const g = await (await post({ phone: '+255754000111', name: 'Ben', roles: ['finance'], lang: 'en' })).json();
  assertEquals(g.status, 'granted');
  assertMatch(texts[1].body, /^Hi Ben, you now have Finance access on Velaro Events\./);

  assertEquals((await h(req('DELETE', '/admin/users/invites/inv-1', { token: 'a', otp: totp(SECRET, now) }))).status, 200);
  assertEquals((await h(req('DELETE', '/admin/users/invites/inv-1', { token: 'a', otp: totp(SECRET, now) }))).status, 404);
  assertEquals(audits, ['staff_invite:+255712345678: support', 'set_roles:+255754000111: finance', 'staff_invite.cancelled:inv-1']);
});

Deno.test('admin users: an invite is still saved when the SMS cannot go out', async () => {
  const { store } = memoryStore();
  store.totpSecret = () => Promise.resolve(SECRET);
  store.inviteStaff = () => Promise.resolve({ status: 'invited' as const, userId: null, inviteId: 'i' });
  const now = 1_765_000_000_000;
  const h = adminHandler({
    store, key: () => KEY, userFor: () => Promise.resolve(ADMIN), origins: [ORIGIN], now: () => now,
    sms: () => ({ send: () => Promise.reject(new Error('No SMS gateway has its keys set')) }),
  });
  const out = await (await h(req('POST', '/admin/users/invite', { token: 'a', otp: totp(SECRET, now), body: { phone: '+255712345678', roles: ['finance'] } }))).json();
  assertEquals([out.status, out.sms, out.smsError], ['invited', false, 'No SMS gateway has its keys set']);
});
