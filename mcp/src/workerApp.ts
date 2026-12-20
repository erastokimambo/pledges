// Hosted Pledges MCP server on Cloudflare (entry: worker.ts), served by the Pages project that hosts the web app
// (built into web/dist/_worker.js; web/dist/_routes.json sends only /mcp, /oauth/* and /.well-known/* here).
//
//   https://<site>/mcp                         the MCP endpoint (Streamable HTTP, stateless)
//   https://<site>/oauth/authorize             "Sign in to connect" page (phone + texted code, or email + password)
//   https://<site>/oauth/token, /oauth/register  OAuth 2.1 token and dynamic client registration
//   https://<site>/.well-known/oauth-*         discovery metadata
//
// Bindings (Pages project settings): OAUTH_KV (KV namespace), VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
// (the same public values the web app is built with). No secrets: OAuth tokens are random, stored hashed
// in KV, and each grant's props (the person's Supabase session) are encrypted with the token itself.
// Event data is always read and written as the signed-in person, so Row-Level Security applies.

import { AuthorizationError, CimdFetchError, OAuthError, OAuthProvider, type AuthRequest, type TokenExchangeCallbackOptions } from '@cloudflare/workers-oauth-provider';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker-provider.js';
import type { ExecutionContext, KVNamespace } from '@cloudflare/workers-types';
import { createClient, type Session } from '@supabase/supabase-js';
import { otpCode } from '../../web/src/auth/errors';
import { normalizePhone } from '../../web/src/domain/phone';
import { buildServer } from './server';
import { messagePage, signInPage, type PageModel, type Step } from './signinPage';
import { contextForToken, type SupabaseConfig } from './supabase';

export interface Env {
  OAUTH_KV: KVNamespace;
  ASSETS?: { fetch: typeof fetch };
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

/** What each grant carries: the person's Supabase session. Encrypted at rest by the provider. */
export interface Props {
  uid: string;
  at: string;
  rt: string;
  /** Supabase access token expiry, seconds since epoch. */
  exp: number;
}

export const SCOPE = 'pledges';
const OAUTH_PREFIXES = ['/mcp', '/oauth/', '/.well-known/'];

export function supabaseConfig(env: Env): SupabaseConfig {
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set on this deployment.');
  return { url: url.replace(/\/$/, ''), anonKey };
}

const anonClient = (c: SupabaseConfig) =>
  createClient(c.url, c.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

const propsOf = (s: Session): Props => ({
  uid: s.user.id,
  at: s.access_token,
  rt: s.refresh_token,
  exp: s.expires_at ?? Math.floor(Date.now() / 1000) + (s.expires_in ?? 3600),
});

/** Our access token must die before the Supabase token inside it, so a tool call never needs a refresh. */
const ttlFor = (p: Props) => Math.max(60, Math.min(3600, p.exp - Math.floor(Date.now() / 1000) - 120));

export async function exchange(opts: TokenExchangeCallbackOptions<Env>) {
  const props = opts.props as Props;
  if (opts.grantType === 'authorization_code') return { accessTokenTTL: ttlFor(props) };
  if (opts.grantType === 'refresh_token') {
    const { data, error } = await anonClient(supabaseConfig(opts.env)).auth.refreshSession({ refresh_token: props.rt });
    if (error || !data.session) {
      throw new OAuthError('invalid_grant', { description: 'Your Velaro Events sign-in has ended. Connect again to sign in.' });
    }
    const next = propsOf(data.session);
    return { newProps: next, accessTokenProps: next, accessTokenTTL: ttlFor(next) };
  }
}

// ---------- /mcp ----------

const mcpHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props?: Props }): Promise<Response> {
    if (request.method !== 'POST') {
      return Response.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }, { status: 405, headers: { Allow: 'POST' } });
    }
    const props = ctx.props;
    if (!props?.at) return Response.json({ error: 'invalid_token' }, { status: 401 });
    let toolCtx;
    try {
      toolCtx = await contextForToken(supabaseConfig(env), props.at, new URL(request.url).origin);
    } catch (e) {
      console.error('[pledges-mcp] session failed', e);
      return Response.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Could not open your Velaro Events session. Connect again.' }, id: null }, { status: 401 });
    }
    const server = buildServer(toolCtx, { jsonSchemaValidator: new CfWorkerJsonSchemaValidator() });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
};

// ---------- /oauth/authorize ----------

const html = (body: string, status = 200, headers = new Headers()) => {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  return new Response(body, { status, headers });
};

type Described = Pick<PageModel, 'clientName' | 'clientDomain' | 'redirectHost' | 'redirectIsLoopback'>;
const pageKey = (handle: string) => `pledges:consent:${handle}`;

const ERRORS: Record<string, string> = {
  bad_phone: 'Check the number: a Tanzanian mobile like 0754 123 456.',
  wait: 'A code was sent a moment ago. Wait a minute, then ask for a new one.',
  send_failed: 'We could not text a code just now. Try again, or use email instead.',
  too_many_requests: 'Too many tries. Wait a few minutes and try again.',
  network: 'Velaro Events could not be reached. Try again.',
  server: 'Something went wrong. Try again.',
  wrong_code: 'That code is wrong or has expired. Check the SMS, or send a new code.',
  bad_code: 'Enter the 6-digit code from the SMS.',
  bad_login: 'Wrong email or password.',
  unconfirmed: 'Confirm your email address first (check your inbox), then try again.',
};

async function authorize(request: Request, env: Env): Promise<Response> {
  const oauth = (env as Env & { OAUTH_PROVIDER: OAuthApi }).OAUTH_PROVIDER;
  try {
    if (request.method === 'GET') {
      const authReq = await oauth.parseAuthRequest(request);
      const d = await oauth.describeConsent(authReq);
      const consent = await oauth.beginConsent(authReq);
      const described: Described = { clientName: d.clientName, clientDomain: d.clientDomain, redirectHost: d.redirectHost, redirectIsLoopback: d.redirectIsLoopback };
      // Kept so the page can be shown again between the phone and code steps (expires with the handle).
      await env.OAUTH_KV.put(pageKey(consent.handle), JSON.stringify(described), { expirationTtl: 900 });
      return html(signInPage({ ...described, handle: consent.handle, step: 'phone' }), 200, consent.headers);
    }
    if (request.method !== 'POST') return html(messagePage('Not allowed', 'Open this page from your app.'), 405);

    const form = await request.formData();
    const f = (k: string) => String(form.get(k) ?? '').trim();
    const handle = f('handle');
    const described = handle ? await env.OAUTH_KV.get<Described>(pageKey(handle), 'json') : null;
    if (!described) return html(messagePage('This page has expired', 'The sign-in page is only good for a few minutes.'), 400);
    const page = (m: Partial<PageModel> & { step: Step }, status = 200) => html(signInPage({ ...described, handle, ...m }), status);

    if (f('decision') === 'deny') {
      const denied = await oauth.denyConsent(request, handle);
      await env.OAUTH_KV.delete(pageKey(handle));
      return new Response(null, { status: 302, headers: denied.headers });
    }

    const sb = anonClient(supabaseConfig(env));
    let session: Session | null = null;
    switch (f('step')) {
      case 'email':
        return page({ step: 'email' });
      case 'phone':
        return page({ step: 'phone' });
      case 'send': {
        const phone = normalizePhone(f('phone'));
        if (!phone) return page({ step: 'phone', phone: f('phone'), error: ERRORS.bad_phone }, 400);
        const { error } = await sb.auth.signInWithOtp({ phone });
        if (error) return page({ step: 'phone', phone, error: ERRORS[otpCode(error)] ?? ERRORS.server }, 400);
        return page({ step: 'code', phone, notice: 'Code sent. It lasts 10 minutes.' });
      }
      case 'verify': {
        const phone = normalizePhone(f('phone'));
        const code = f('code').replace(/\D/g, '');
        if (!phone) return page({ step: 'phone', error: ERRORS.bad_phone }, 400);
        if (!/^\d{6}$/.test(code)) return page({ step: 'code', phone, error: ERRORS.bad_code }, 400);
        const { data, error } = await sb.auth.verifyOtp({ phone, token: code, type: 'sms' });
        if (error || !data.session) return page({ step: 'code', phone, error: ERRORS[error ? otpCode(error) : 'server'] ?? ERRORS.wrong_code }, 400);
        session = data.session;
        break;
      }
      case 'password': {
        const email = f('email').toLowerCase();
        const { data, error } = await sb.auth.signInWithPassword({ email, password: String(form.get('password') ?? '') });
        if (error || !data.session) {
          const key = error?.code === 'email_not_confirmed' ? 'unconfirmed' : error?.status === 429 ? 'too_many_requests' : 'bad_login';
          return page({ step: 'email', email, error: ERRORS[key] }, 400);
        }
        session = data.session;
        break;
      }
      default:
        return page({ step: 'phone' });
    }

    const approved = await oauth.approveConsent(request, handle, { scope: [SCOPE] });
    const props = propsOf(session);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: props.uid,
      metadata: { via: session.user.phone ? 'phone' : 'email' },
      scope: [SCOPE],
      props,
    });
    await env.OAUTH_KV.delete(pageKey(handle));
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError) {
      const text = e instanceof AuthorizationError ? e.description : 'This app could not be verified.';
      return html(messagePage('Could not connect', text || 'Start connecting again from your app.'), 400);
    }
    throw e;
  }
}

type OAuthApi = {
  parseAuthRequest(r: Request): Promise<AuthRequest>;
  describeConsent(a: AuthRequest): Promise<{ clientName: string; clientDomain?: string; redirectHost: string; redirectIsLoopback: boolean }>;
  beginConsent(a: AuthRequest): Promise<{ handle: string; headers: Headers }>;
  approveConsent(r: Request, handle: string, o?: { scope?: string[] }): Promise<{ request: AuthRequest; headers: Headers }>;
  denyConsent(r: Request, handle: string): Promise<{ headers: Headers }>;
  completeAuthorization(o: { request: AuthRequest; userId: string; metadata: unknown; scope: string[]; props: unknown }): Promise<{ redirectTo: string }>;
};

const defaultHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/oauth/authorize') return authorize(request, env);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};

// The resource URL must be absolute, and preview deployments have their own hostnames: one provider per origin.
const providers = new Map<string, OAuthProvider<Env>>();
export function providerFor(origin: string) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: mcpHandler as never,
      defaultHandler: defaultHandler as never,
      authorizeEndpoint: '/oauth/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: [SCOPE],
      accessTokenTTL: 3000,
      refreshTokenTTL: 30 * 24 * 3600,
      refreshTokenIdleTTL: 30 * 24 * 3600,
      tokenExchangeCallback: exchange,
      clientIdMetadataDocumentEnabled: false,
      resourceMetadata: {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        resource_name: 'Velaro Events',
      },
    });
    providers.set(origin, p);
  }
  return p;
}

export const workerHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const ours = OAUTH_PREFIXES.some((p) => url.pathname === p.replace(/\/$/, '') || url.pathname.startsWith(p));
    if (!ours && env.ASSETS) return env.ASSETS.fetch(request); // the web app (also covered by _routes.json)
    return providerFor(url.origin).fetch(request, env, ctx);
  },
};
