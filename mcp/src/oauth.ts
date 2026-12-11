// OAuth 2.1 for the hosted MCP server. The MCP SDK provides the endpoints (metadata,
// dynamic client registration, PKCE, token exchange); this file decides who the user is.
// People sign in with their Pledges email and password on our own page. We check them with
// Firebase Auth and then only ever act as that user (see sessions.ts), so firestore.rules apply.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { Kv } from './kv';

export const SCOPE = 'pledges';
const ACCESS_TTL_S = 60 * 60; // 1 hour
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CODE_TTL_MS = 5 * 60 * 1000;
const PENDING_TTL_MS = 15 * 60 * 1000;

export interface Identity {
  /** Checks an email and password with Firebase Auth. Throws if wrong. */
  verifyPassword(email: string, password: string): Promise<{ uid: string }>;
  /** Current account state, so a disabled or unverified account stops working. */
  getUser(uid: string): Promise<{ uid: string; email?: string; emailVerified: boolean; disabled: boolean } | null>;
}

interface Pending { clientId: string; redirectUri: string; codeChallenge: string; state?: string; scopes: string[]; resource?: string }
interface Code { clientId: string; redirectUri: string; codeChallenge: string; uid: string; scopes: string[]; resource?: string }
interface Refresh { clientId: string; uid: string; scopes: string[]; resource?: string }

const rand = () => randomBytes(32).toString('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest('base64url');
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function loginPage(reqId: string, clientName: string, error?: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in to Pledges</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f6f4;margin:0;display:grid;place-items:center;min-height:100vh}
main{background:#fff;padding:32px;border-radius:12px;box-shadow:0 1px 4px #0002;width:min(360px,90vw)}
h1{font-size:20px;margin:0 0 4px}p{color:#555;font-size:14px;margin:0 0 20px}label{display:block;font-size:14px;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font-size:16px}
button{margin-top:20px;width:100%;padding:12px;border:0;border-radius:8px;background:#1b5e20;color:#fff;font-size:16px;cursor:pointer}
.err{color:#b71c1c;background:#fdecea;padding:8px 12px;border-radius:8px;font-size:14px}</style></head>
<body><main><h1>Sign in to Pledges</h1><p>${esc(clientName)} wants to manage your events as you. It can only see events you are on the committee of.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
<form method="post" action="/oauth/login"><input type="hidden" name="req" value="${esc(reqId)}">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Sign in and allow</button></form></main></body></html>`;
}

export class PledgesOAuthProvider implements OAuthServerProvider {
  constructor(
    private kv: Kv,
    private identity: Identity,
    private secret: string,
    private now = () => Date.now(),
  ) {
    if (!secret || secret.length < 32) throw new Error('MCP_TOKEN_SECRET must be at least 32 characters.');
  }

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: async (id) => (await this.kv.get<OAuthClientInformationFull>('client', id)) ?? undefined,
      registerClient: async (client) => {
        const full = client as OAuthClientInformationFull;
        await this.kv.set('client', full.client_id, full);
        return full;
      },
    };
  }

  /** Shows our sign-in page. The page carries only a random id; the request details stay on the server. */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    const reqId = rand();
    await this.kv.set<Pending>('pending', hash(reqId), {
      clientId: client.client_id, redirectUri: params.redirectUri, codeChallenge: params.codeChallenge,
      state: params.state, scopes: params.scopes?.length ? params.scopes : [SCOPE], resource: params.resource?.href,
    }, PENDING_TTL_MS);
    res.status(200).type('html').send(loginPage(reqId, client.client_name ?? 'An app'));
  }

  /** Handles the sign-in form. Returns where to send the browser, or a page to show again with an error. */
  async completeLogin(reqId: string, email: string, password: string): Promise<{ redirect: string } | { page: string; status: number }> {
    const pending = reqId ? await this.kv.get<Pending>('pending', hash(reqId)) : null;
    if (!pending) return { status: 400, page: loginPage('', 'This sign-in link', 'This sign-in has expired. Go back to the app and connect again.') };
    const client = await this.clientsStore.getClient(pending.clientId);
    const again = (msg: string) => ({ status: 401, page: loginPage(reqId, client?.client_name ?? 'An app', msg) });
    let uid: string;
    try {
      uid = (await this.identity.verifyPassword(email.trim(), password)).uid;
    } catch {
      return again('Email or password is not correct.');
    }
    const u = await this.identity.getUser(uid);
    if (!u || u.disabled) return again('This account is disabled.');
    if (!u.emailVerified) return again('Verify your email address first (check your inbox), then sign in again.');
    await this.kv.del('pending', hash(reqId));
    const code = rand();
    await this.kv.set<Code>('code', hash(code), {
      clientId: pending.clientId, redirectUri: pending.redirectUri, codeChallenge: pending.codeChallenge,
      uid, scopes: pending.scopes, resource: pending.resource,
    }, CODE_TTL_MS);
    const to = new URL(pending.redirectUri);
    to.searchParams.set('code', code);
    if (pending.state) to.searchParams.set('state', pending.state);
    return { redirect: to.href };
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string) {
    const c = await this.kv.get<Code>('code', hash(code));
    if (!c || c.clientId !== client.client_id) throw new InvalidGrantError('Invalid or expired authorization code');
    return c.codeChallenge;
  }

  async exchangeAuthorizationCode(client: OAuthClientInformationFull, code: string, _verifier?: string, redirectUri?: string): Promise<OAuthTokens> {
    const c = await this.kv.get<Code>('code', hash(code));
    if (!c || c.clientId !== client.client_id) throw new InvalidGrantError('Invalid or expired authorization code');
    if (redirectUri && redirectUri !== c.redirectUri) throw new InvalidGrantError('redirect_uri does not match');
    await this.kv.del('code', hash(code)); // single use
    return this.issue({ clientId: c.clientId, uid: c.uid, scopes: c.scopes, resource: c.resource });
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string): Promise<OAuthTokens> {
    const r = await this.kv.get<Refresh>('refresh', hash(refreshToken));
    if (!r || r.clientId !== client.client_id) throw new InvalidGrantError('Invalid refresh token');
    await this.kv.del('refresh', hash(refreshToken)); // rotate
    const u = await this.identity.getUser(r.uid);
    if (!u || u.disabled || !u.emailVerified) throw new InvalidGrantError('Account is no longer active');
    return this.issue(r);
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const [v, body, sig] = token.split('.');
    if (v !== 'p1' || !body || !sig) throw new InvalidTokenError('Invalid token');
    const expected = Buffer.from(this.sign(body));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new InvalidTokenError('Invalid token');
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as { sub: string; cid: string; exp: number; scp: string[]; aud?: string };
    if (p.exp * 1000 < this.now()) throw new InvalidTokenError('Token has expired');
    return { token, clientId: p.cid, scopes: p.scp, expiresAt: p.exp, resource: p.aud ? new URL(p.aud) : undefined, extra: { uid: p.sub } };
  }

  async revokeToken(_client: OAuthClientInformationFull, req: OAuthTokenRevocationRequest) {
    await this.kv.del('refresh', hash(req.token));
  }

  private sign(body: string) {
    return createHmac('sha256', this.secret).update(body).digest('base64url');
  }

  private async issue(r: Refresh): Promise<OAuthTokens> {
    const exp = Math.floor(this.now() / 1000) + ACCESS_TTL_S;
    const body = b64({ sub: r.uid, cid: r.clientId, exp, scp: r.scopes, aud: r.resource });
    const refresh = rand();
    await this.kv.set<Refresh>('refresh', hash(refresh), r, REFRESH_TTL_MS);
    return {
      access_token: `p1.${body}.${this.sign(body)}`,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_S,
      refresh_token: refresh,
      scope: r.scopes.join(' '),
    };
  }
}
