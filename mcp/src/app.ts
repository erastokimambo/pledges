// The hosted MCP server's HTTP app: OAuth endpoints, the sign-in form and /mcp.
// Kept separate from http.ts (which wires Supabase) so tests can run it with fakes.

import express from 'express';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildServer } from './server';
import { SCOPE, type PledgesOAuthProvider } from './oauth';
import type { Ctx } from './context';

export interface AppDeps {
  publicUrl: URL;
  provider: PledgesOAuthProvider;
  ctxFor: (uid: string) => Promise<Ctx>;
}

/** A few sign-in attempts per minute per address, to slow password guessing. */
function loginLimiter(max = 10, windowMs = 60_000) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip ?? 'x';
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) hits.set(key, { n: 1, reset: now + windowMs });
    else if (++h.n > max) return res.status(429).type('text').send('Too many sign-in attempts. Wait a minute and try again.');
    if (hits.size > 10_000) hits.clear();
    next();
  };
}

export function createApp({ publicUrl, provider, ctxFor }: AppDeps) {
  const app = express();
  app.set('trust proxy', 1); // hosts such as Cloud Run sit behind a front-end proxy
  const mcpUrl = new URL('/mcp', publicUrl);

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.use(mcpAuthRouter({
    provider,
    issuerUrl: publicUrl,
    resourceServerUrl: mcpUrl,
    scopesSupported: [SCOPE],
    resourceName: 'Pledges (Michango)',
  }));

  const formBody = express.urlencoded({ extended: false, limit: '10kb' });
  const send = (res: express.Response, out: Awaited<ReturnType<PledgesOAuthProvider['completeLogin']>>) =>
    'redirect' in out ? res.redirect(302, out.redirect) : res.status(out.status).type('html').send(out.page);
  const field = (req: express.Request, k: string) => String(req.body?.[k] ?? '');

  app.post('/oauth/login', loginLimiter(), formBody, async (req, res) => {
    send(res, await provider.completeLogin(field(req, 'req'), field(req, 'email'), field(req, 'password')));
  });
  app.post('/oauth/phone/send', loginLimiter(), formBody, async (req, res) => {
    send(res, await provider.sendPhoneCode(field(req, 'req'), field(req, 'phone'), req.ip ?? ''));
  });
  app.post('/oauth/phone/verify', loginLimiter(), formBody, async (req, res) => {
    send(res, await provider.verifyPhoneCode(field(req, 'req'), field(req, 'phone'), field(req, 'code'), req.ip ?? ''));
  });

  const auth = requireBearerAuth({ verifier: provider, requiredScopes: [SCOPE], resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) });

  // Stateless Streamable HTTP: a fresh MCP server per request, for the user the token names.
  app.post('/mcp', auth, express.json({ limit: '1mb' }), async (req, res) => {
    const uid = req.auth?.extra?.uid;
    if (typeof uid !== 'string') return res.status(401).json({ error: 'invalid_token' });
    let ctx: Ctx;
    try {
      ctx = await ctxFor(uid);
    } catch (e) {
      console.error('[pledges-mcp] session failed', e);
      return res.status(503).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Could not open your Pledges session. Try again.' }, id: null });
    }
    const server = buildServer(ctx);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  const notAllowed = (_req: express.Request, res: express.Response) =>
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);

  return app;
}
