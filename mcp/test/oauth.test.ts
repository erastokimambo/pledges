import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { memoryKv } from '../src/kv';
import { PledgesOAuthProvider, type Identity } from '../src/oauth';
import { COMMITTEE, memoryStore, seed } from './helpers';
import type { Ctx } from '../src/context';

const users: Record<string, { uid: string; password: string; emailVerified: boolean; disabled: boolean }> = {
  'asha@example.com': { uid: 'u-asha', password: 'right-pass', emailVerified: true, disabled: false },
  'new@example.com': { uid: 'u-new', password: 'right-pass', emailVerified: false, disabled: false },
};
const identity: Identity = {
  async verifyPassword(email, password) {
    const u = users[email];
    if (!u || u.password !== password) throw new Error('bad');
    return { uid: u.uid };
  },
  async getUser(uid) {
    if (uid === 'u-phone') return { uid, phoneNumber: '+255754000111', emailVerified: false, disabled: false };
    const [email, u] = Object.entries(users).find(([, x]) => x.uid === uid) ?? [];
    return u ? { uid, email, emailVerified: u.emailVerified, disabled: u.disabled } : null;
  },
  phone: {
    async send(phone, clientIp) {
      sentFrom.push(clientIp);
      if (!/^0?7\d{8}$|^\+2557\d{8}$/.test(phone.replace(/\s/g, ''))) throw new Error('bad_phone');
      return { phone: '+255754000111' };
    },
    async verify(phone, code) {
      if (phone !== '+255754000111' || code !== '123456') throw new Error('bad_code');
      return { uid: 'u-phone' };
    },
  },
};
const sentFrom: string[] = [];

let base = '';
let close: () => void;
const opened: string[] = [];
const SECRET = 'x'.repeat(40);

beforeAll(async () => {
  const provider = new PledgesOAuthProvider(memoryKv(), identity, SECRET);
  const store = memoryStore(seed());
  const ctxFor = async (uid: string): Promise<Ctx> => {
    opened.push(uid);
    return { store, user: { ...COMMITTEE, uid }, appUrl: 'https://pledges.test' };
  };
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = createApp({ publicUrl: new URL('http://127.0.0.1'), provider, ctxFor }).listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterAll(() => close());

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

async function register() {
  const r = await fetch(`${base}/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.example/callback'], token_endpoint_auth_method: 'none' }),
  });
  expect(r.status).toBe(201);
  return (await r.json()) as { client_id: string };
}

async function startAuthorize(clientId: string) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: 'https://claude.example/callback',
    code_challenge: challenge, code_challenge_method: 'S256', state: 'st8', scope: 'pledges',
  });
  const page = await (await fetch(`${base}/authorize?${q}`)).text();
  const reqId = page.match(/name="req" value="([^"]+)"/)![1];
  return { verifier, reqId, page };
}

async function login(reqId: string, email: string, password: string) {
  return fetch(`${base}/oauth/login`, { method: 'POST', headers: FORM, body: form({ req: reqId, email, password }), redirect: 'manual' });
}

async function fullFlow() {
  const { client_id } = await register();
  const { verifier, reqId } = await startAuthorize(client_id);
  const r = await login(reqId, 'asha@example.com', 'right-pass');
  const code = new URL(r.headers.get('location')!).searchParams.get('code')!;
  const tok = await fetch(`${base}/token`, {
    method: 'POST', headers: FORM,
    body: form({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id, redirect_uri: 'https://claude.example/callback' }),
  });
  return { client_id, code, verifier, tokens: (await tok.json()) as { access_token: string; refresh_token: string; expires_in: number } };
}

const mcp = (token: string | null, body: unknown) =>
  fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

async function rpcResult(r: Response) {
  const text = await r.text();
  const line = text.split('\n').find((l) => l.startsWith('data: '));
  return JSON.parse(line ? line.slice(6) : text);
}

describe('hosted sign-in (OAuth)', () => {
  it('advertises OAuth metadata for the /mcp resource', async () => {
    const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
    expect(meta.resource).toMatch(/\/mcp$/);
    const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    expect(as.code_challenge_methods_supported).toContain('S256');
  });

  it('asks for a token on /mcp', async () => {
    const r = await mcp(null, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toMatch(/resource_metadata=/);
  });

  it('shows a sign-in page and refuses a wrong password', async () => {
    const { client_id } = await register();
    const { reqId, page } = await startAuthorize(client_id);
    expect(page).toMatch(/Claude wants to manage your events/);
    const r = await login(reqId, 'asha@example.com', 'wrong');
    expect(r.status).toBe(401);
    expect(await r.text()).toMatch(/not correct/);
  });

  it('refuses an account whose email is not verified', async () => {
    const { client_id } = await register();
    const { reqId } = await startAuthorize(client_id);
    const r = await login(reqId, 'new@example.com', 'right-pass');
    expect(r.status).toBe(401);
    expect(await r.text()).toMatch(/Verify your email/);
  });

  it('signs in, gets tokens, and uses the tools as that user', async () => {
    const { tokens } = await fullFlow();
    expect(tokens.access_token).toMatch(/^p1\./);
    const init = await mcp(tokens.access_token, {
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } },
    });
    expect(init.status).toBe(200);
    const res = await rpcResult(await mcp(tokens.access_token, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'whoami', arguments: {} } }));
    expect(JSON.parse(res.result.content[0].text).uid).toBe('u-asha');
    expect(opened).toContain('u-asha');
  });

  it('signs in with a mobile number and a texted code', async () => {
    const { client_id } = await register();
    const { reqId, page, verifier } = await startAuthorize(client_id);
    expect(page).toMatch(/Text me a code/);
    expect(page).toMatch(/or with email/);

    const bad = await fetch(`${base}/oauth/phone/send`, { method: 'POST', headers: FORM, body: form({ req: reqId, phone: '12' }) });
    expect(await bad.text()).toMatch(/doesn&#39;t look right/);

    const sent = await fetch(`${base}/oauth/phone/send`, { method: 'POST', headers: FORM, body: form({ req: reqId, phone: '0754 000 111' }) });
    const codePage = await sent.text();
    expect(codePage).toMatch(/We texted a code to \+255754000111/);
    expect(sentFrom.at(-1)).toMatch(/127\.0\.0\.1/);

    const wrong = await fetch(`${base}/oauth/phone/verify`, { method: 'POST', headers: FORM, body: form({ req: reqId, phone: '+255754000111', code: '000000' }), redirect: 'manual' });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toMatch(/code isn&#39;t right/);

    const ok = await fetch(`${base}/oauth/phone/verify`, { method: 'POST', headers: FORM, body: form({ req: reqId, phone: '+255754000111', code: '123456' }), redirect: 'manual' });
    expect(ok.status).toBe(302);
    const code = new URL(ok.headers.get('location')!).searchParams.get('code')!;
    const tok = await fetch(`${base}/token`, { method: 'POST', headers: FORM, body: form({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id, redirect_uri: 'https://claude.example/callback' }) });
    expect(tok.status).toBe(200);
    const res = await rpcResult(await mcp((await tok.json()).access_token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'whoami', arguments: {} } }));
    expect(JSON.parse(res.result.content[0].text).uid).toBe('u-phone');
  });

  it('codes are single use and need the right PKCE verifier', async () => {
    const { client_id, code, verifier } = await fullFlow();
    const again = await fetch(`${base}/token`, { method: 'POST', headers: FORM, body: form({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id }) });
    expect(again.status).toBe(400);

    const c2 = await register();
    const { reqId } = await startAuthorize(c2.client_id);
    const code2 = new URL((await login(reqId, 'asha@example.com', 'right-pass')).headers.get('location')!).searchParams.get('code')!;
    const bad = await fetch(`${base}/token`, { method: 'POST', headers: FORM, body: form({ grant_type: 'authorization_code', code: code2, code_verifier: 'wrong'.repeat(10), client_id: c2.client_id }) });
    expect(bad.status).toBe(400);
  });

  it('rotates refresh tokens', async () => {
    const { client_id, tokens } = await fullFlow();
    const r1 = await fetch(`${base}/token`, { method: 'POST', headers: FORM, body: form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id }) });
    expect(r1.status).toBe(200);
    const r2 = await fetch(`${base}/token`, { method: 'POST', headers: FORM, body: form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id }) });
    expect(r2.status).toBe(400);
  });

  it('rejects a tampered or expired access token', async () => {
    const { tokens } = await fullFlow();
    const [v, body, sig] = tokens.access_token.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    const forged = `${v}.${Buffer.from(JSON.stringify({ ...claims, sub: 'u-admin' })).toString('base64url')}.${sig}`;
    expect((await mcp(forged, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401);

    const later = new PledgesOAuthProvider(memoryKv(), identity, SECRET, () => Date.now() + 2 * 60 * 60 * 1000);
    await expect(later.verifyAccessToken(tokens.access_token)).rejects.toThrow(/expired/);
  });

  it('needs a strong token secret', () => {
    expect(() => new PledgesOAuthProvider(memoryKv(), identity, 'short')).toThrow(/32 characters/);
  });
});
