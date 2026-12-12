// The Cloudflare-hosted server end to end, in Node: register a client, sign in by phone code on our page,
// swap the code for tokens, call /mcp, refresh. Supabase is faked at the fetch level; KV is in memory.
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker';
import type { Env } from '../src/workerApp';

const ORIGIN = 'https://michango.test';
const SB = 'https://sb.test';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

function memoryKv() {
  const m = new Map<string, { value: string; metadata?: unknown }>();
  return {
    m,
    async get(key: string, type?: unknown) {
      const v = m.get(key)?.value ?? null;
      const t = typeof type === 'string' ? type : (type as { type?: string } | undefined)?.type;
      return v !== null && t === 'json' ? JSON.parse(v) : v;
    },
    async getWithMetadata(key: string, type?: unknown) {
      const e = m.get(key);
      return { value: e ? await this.get(key, type) : null, metadata: e?.metadata ?? null };
    },
    async put(key: string, value: string, opts?: { metadata?: unknown }) { m.set(key, { value, metadata: opts?.metadata }); },
    async delete(key: string) { m.delete(key); },
    async list(opts: { prefix?: string } = {}) {
      const keys = [...m.entries()].filter(([k]) => k.startsWith(opts.prefix ?? '')).map(([name, e]) => ({ name, metadata: e.metadata }));
      return { keys, list_complete: true, cursor: '' };
    },
  };
}

const kv = memoryKv();
const env = { OAUTH_KV: kv, VITE_SUPABASE_URL: SB, VITE_SUPABASE_ANON_KEY: 'anon' } as unknown as Env;
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as never;
const call = (path: string, init: RequestInit = {}) => worker.fetch(new Request(ORIGIN + path, init), env, ctx);

const user = { id: 'u-phone', aud: 'authenticated', phone: '255754000111', phone_confirmed_at: '2026-12-01T00:00:00Z', email: '', user_metadata: { name: 'Mama Neema' }, app_metadata: {}, created_at: '' };
let issued = 0;
const session = () => {
  issued++;
  return { access_token: `sb-at-${issued}`, refresh_token: `sb-rt-${issued}`, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user };
};
const sbCalls: string[] = [];
let refreshWorks = true;

beforeAll(() => {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin !== SB) return real(input, init);
    const path = url.pathname + (url.searchParams.get('grant_type') ? `?${url.searchParams.get('grant_type')}` : '');
    sbCalls.push(`${req.method} ${path} ${req.headers.get('authorization') ?? ''}`);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    if (path === '/auth/v1/otp') return body.phone === '+255754000111' ? json({}) : json({ code: 400, error_code: 'validation_failed', msg: 'bad' }, 400);
    if (path === '/auth/v1/verify') return body.token === '123456' ? json(session()) : json({ code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403);
    if (path === '/auth/v1/token?refresh_token') return refreshWorks ? json(session()) : json({ code: 400, error_code: 'refresh_token_not_found', msg: 'no' }, 400);
    if (path === '/auth/v1/user') return json(user);
    if (url.pathname.startsWith('/rest/v1/')) return json([]);
    return json({ msg: 'unexpected ' + path }, 404);
  });
});
afterAll(() => vi.unstubAllGlobals());

const cookieJar = new Map<string, string>();
const keepCookies = (r: Response) => {
  for (const c of r.headers.getSetCookie()) { const [kv1] = c.split(';'); const i = kv1.indexOf('='); cookieJar.set(kv1.slice(0, i), kv1.slice(i + 1)); }
};
const cookie = () => [...cookieJar].map(([k, v]) => `${k}=${v}`).join('; ');
const post = (path: string, fields: Record<string, string>) =>
  call(path, { method: 'POST', body: new URLSearchParams(fields), headers: { Cookie: cookie(), 'Content-Type': 'application/x-www-form-urlencoded' } });
const handleOf = (html: string) => /name="handle" value="([^"]+)"/.exec(html)![1];
const rpc = (token: string, method: string, params: unknown = {}, id = 1) =>
  call('/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });

describe('hosted MCP on Cloudflare', () => {
  let clientId = '';
  let tokens: { access_token: string; refresh_token: string; expires_in: number };
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  it('publishes discovery metadata for /mcp', async () => {
    const r = await call('/.well-known/oauth-protected-resource/mcp');
    expect(r.status).toBe(200);
    const meta = await r.json() as { resource: string; authorization_servers: string[] };
    expect(meta.resource).toBe(`${ORIGIN}/mcp`);
    const as = await (await call('/.well-known/oauth-authorization-server')).json() as Record<string, string>;
    expect(as.authorization_endpoint).toBe(`${ORIGIN}/oauth/authorize`);
    expect(as.registration_endpoint).toBe(`${ORIGIN}/oauth/register`);
  });

  it('asks for sign-in when /mcp has no token', async () => {
    const r = await rpc('nope', 'tools/list');
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toMatch(/resource_metadata=/);
  });

  it('registers a client', async () => {
    const r = await call('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' }) });
    expect(r.status).toBe(201);
    clientId = ((await r.json()) as { client_id: string }).client_id;
  });

  it('signs in with a texted code on the branded page and redirects back with a code', async () => {
    const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 's1', resource: `${ORIGIN}/mcp`, scope: 'pledges' });
    const page = await call(`/oauth/authorize?${q}`);
    expect(page.status).toBe(200);
    keepCookies(page);
    const html = await page.text();
    expect(html).toContain('/brand/lockup-ink.svg');
    expect(html).toContain('<strong>Claude</strong> wants to use your Michango account');
    expect(html).toContain('claude.ai');
    const handle = handleOf(html);

    const bad = await post('/oauth/authorize', { handle, step: 'send', phone: '12' });
    expect(await bad.text()).toContain('Check the number');

    const sent = await post('/oauth/authorize', { handle, step: 'send', phone: '0754 000 111' });
    const codeHtml = await sent.text();
    expect(codeHtml).toContain('autocomplete="one-time-code"');

    const wrong = await post('/oauth/authorize', { handle, step: 'verify', phone: '+255754000111', code: '000000' });
    expect(await wrong.text()).toContain('wrong or has expired');

    const ok = await post('/oauth/authorize', { handle, step: 'verify', phone: '+255754000111', code: '123456' });
    expect(ok.status).toBe(302);
    const loc = new URL(ok.headers.get('location')!);
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(loc.searchParams.get('state')).toBe('s1');

    const r = await call('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: loc.searchParams.get('code')!, code_verifier: verifier, client_id: clientId, redirect_uri: REDIRECT, resource: `${ORIGIN}/mcp` }),
    });
    expect(r.status).toBe(200);
    tokens = await r.json() as typeof tokens;
    expect(tokens.expires_in).toBeLessThanOrEqual(3600 - 120);
    // Nothing secret from Supabase is stored in the clear.
    expect([...kv.m.values()].some((v) => v.value.includes('sb-rt-'))).toBe(false);
  });

  it('serves the tools as the signed-in person, with the brand name and icons', async () => {
    const init = await rpc(tokens.access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(init.status).toBe(200);
    const info = ((await init.json()) as { result: { serverInfo: { title: string; icons: { src: string }[] } } }).result.serverInfo;
    expect(info.title).toBe('Michango (Pledges)');
    expect(info.icons[0].src).toBe(`${ORIGIN}/brand/mark-ink.svg`);

    const list = await rpc(tokens.access_token, 'tools/list', {}, 2);
    const names = ((await list.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    expect(names).toContain('list_events');
    expect(names.some((n) => n.startsWith('admin_'))).toBe(false);

    const who = await rpc(tokens.access_token, 'tools/call', { name: 'whoami', arguments: {} }, 3);
    const text = ((await who.json()) as { result: { content: { text: string }[] } }).result.content[0].text;
    expect(JSON.parse(text)).toMatchObject({ uid: 'u-phone', phone: '+255754000111', verified: true });
    // Data calls carry the person's own Supabase token (Row-Level Security), never a service key.
    expect(sbCalls.filter((c) => c.startsWith('GET /rest/v1/')).every((c) => c.endsWith('Bearer sb-at-1'))).toBe(true);
  });

  it('refreshes the Supabase session along with the OAuth tokens', async () => {
    const r = await call('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId }),
    });
    expect(r.status).toBe(200);
    const next = await r.json() as typeof tokens;
    expect(sbCalls).toContain('POST /auth/v1/token?refresh_token Bearer anon');
    const who = await rpc(next.access_token, 'tools/call', { name: 'whoami', arguments: {} }, 4);
    expect(who.status).toBe(200);
    expect(sbCalls.at(-1)).toMatch(/Bearer sb-at-2$/);
    tokens = next;
  });

  it('ends the connection when the Supabase session is gone', async () => {
    refreshWorks = false;
    const r = await call('/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId }),
    });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toBe('invalid_grant');
  });

  it('lets the person cancel', async () => {
    cookieJar.clear();
    const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 's2', resource: `${ORIGIN}/mcp` });
    const page = await call(`/oauth/authorize?${q}`);
    keepCookies(page);
    const r = await post('/oauth/authorize', { handle: handleOf(await page.text()), decision: 'deny' });
    expect(r.status).toBe(302);
    expect(new URL(r.headers.get('location')!).searchParams.get('error')).toBe('access_denied');
  });
});
