// OAuth 2.1 for the hosted MCP server. The MCP SDK provides the endpoints (metadata,
// dynamic client registration, PKCE, token exchange); this file decides who the user is.
// People sign in on our own page (mobile number and texted code, or email and password). We sign them in
// to Supabase Auth and then only ever act as that user (see sessions.ts), so Row-Level Security applies.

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
  /** Checks an email and password with Supabase Auth (and keeps the session). Throws if wrong. */
  verifyPassword(email: string, password: string): Promise<{ uid: string }>;
  /** Current account state, so a disabled or unconfirmed account stops working. */
  getUser(uid: string): Promise<{ uid: string; email?: string; phoneNumber?: string; emailVerified: boolean; disabled: boolean } | null>;
  /**
   * Sign-in by texted code (Supabase Auth + the Beem Send SMS hook). Optional: without it the page offers email only.
   * Errors carry a code in `message` (bad_phone, wait, bad_code, send_failed, ...).
   */
  phone?: {
    send(phone: string, clientIp: string): Promise<{ phone: string; wait?: number }>;
    verify(phone: string, code: string, clientIp: string): Promise<{ uid: string }>;
  };
}

/** Same wording as the web app's sign-in screen (web/src/i18n.ts, auth.otpErrors). */
const OTP_ERRORS: Record<string, string> = {
  bad_phone: "That mobile number doesn't look right. Type it like 0754 123 456.",
  wait: 'Please wait a minute before asking for another code.',
  too_many_sends: "That's a lot of codes for one number. Try again in an hour, or use your email.",
  send_failed: "The text didn't go out. Check the number, or use your email instead.",
  bad_code: "That code isn't right. Enter the 6-digit code we texted you.",
  expired: 'That code has expired. Send a new one.',
  too_many_tries: 'Too many wrong codes. Send a new one.',
  too_many_requests: 'Too many attempts. Wait a while and try again.',
  signin_failed: "Your code is right, but we couldn't finish signing you in. Try again in a moment.",
};
const otpError = (e: unknown) => OTP_ERRORS[(e as Error)?.message] ?? 'Something went wrong. Please try again.';

const isConfirmed = (u: { emailVerified: boolean; phoneNumber?: string }) => u.emailVerified || !!u.phoneNumber;

interface Pending { clientId: string; redirectUri: string; codeChallenge: string; state?: string; scopes: string[]; resource?: string }
interface Code { clientId: string; redirectUri: string; codeChallenge: string; uid: string; scopes: string[]; resource?: string }
interface Refresh { clientId: string; uid: string; scopes: string[]; resource?: string }

const rand = () => randomBytes(32).toString('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest('base64url');
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface PageState {
  reqId: string;
  clientName: string;
  error?: string;
  /** Offer sign-in by texted code. */
  phone?: boolean;
  /** A code was sent to this number: ask for the code. */
  codeSentTo?: string;
}

export function loginPage({ reqId, clientName, error, phone, codeSentTo }: PageState) {
  const hidden = `<input type="hidden" name="req" value="${esc(reqId)}">`;
  const emailForm = `<form method="post" action="/oauth/login">${hidden}
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Sign in and allow</button></form>`;
  const phoneForm = codeSentTo
    ? `<form method="post" action="/oauth/phone/verify">${hidden}<input type="hidden" name="phone" value="${esc(codeSentTo)}">
<p>We texted a code to ${esc(codeSentTo)}.</p>
<label for="code">Code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required autofocus>
<button type="submit">Sign in and allow</button></form>`
    : `<form method="post" action="/oauth/phone/send">${hidden}
<label for="phone">Mobile number</label><input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="0754 123 456" required>
<button type="submit">Text me a code</button></form>`;
  const body = !reqId ? '' : codeSentTo ? phoneForm : phone ? `${phoneForm}<div class="or">or with email</div>${emailForm}` : emailForm;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in to Pledges</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f6f4;margin:0;display:grid;place-items:center;min-height:100vh}
main{background:#fff;padding:32px;border-radius:12px;box-shadow:0 1px 4px #0002;width:min(360px,90vw)}
h1{font-size:20px;margin:0 0 4px}p{color:#555;font-size:14px;margin:0 0 16px}label{display:block;font-size:14px;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font-size:16px}
button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:8px;background:#1b5e20;color:#fff;font-size:16px;cursor:pointer}
.or{text-align:center;color:#777;font-size:13px;margin:20px 0 4px}
.err{color:#b71c1c;background:#fdecea;padding:8px 12px;border-radius:8px;font-size:14px;margin-bottom:8px}</style></head>
<body><main><h1>Sign in to Pledges</h1><p>${esc(clientName)} wants to manage your events as you. It can only see events you are on the committee of.</p>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
${body}</main></body></html>`;
}

type LoginResult = { redirect: string } | { page: string; status: number };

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
    res.status(200).type('html').send(this.firstPage(reqId, client.client_name ?? 'An app'));
  }

  private async pending(reqId: string) {
    const p = reqId ? await this.kv.get<Pending>('pending', hash(reqId)) : null;
    const client = p ? await this.clientsStore.getClient(p.clientId) : undefined;
    return { p, clientName: client?.client_name ?? 'An app' };
  }

  private page(reqId: string, clientName: string, status: number, error?: string, codeSentTo?: string): LoginResult {
    return { status, page: loginPage({ reqId, clientName, error, phone: !!this.identity.phone, codeSentTo }) };
  }

  private expired(): LoginResult {
    return { status: 400, page: loginPage({ reqId: '', clientName: 'This sign-in link', error: 'This sign-in has expired. Go back to the app and connect again.' }) };
  }

  /** The page shown by authorize(). */
  firstPage(reqId: string, clientName: string) {
    return loginPage({ reqId, clientName, phone: !!this.identity.phone });
  }

  /** A known user passed a sign-in step: check the account, then send the browser back with a code. */
  private async finish(reqId: string, p: Pending, clientName: string, uid: string): Promise<LoginResult> {
    const u = await this.identity.getUser(uid);
    if (!u || u.disabled) return this.page(reqId, clientName, 401, 'This account is disabled.');
    if (!isConfirmed(u)) return this.page(reqId, clientName, 401, 'Verify your email address first (check your inbox), then sign in again.');
    await this.kv.del('pending', hash(reqId));
    const code = rand();
    await this.kv.set<Code>('code', hash(code), {
      clientId: p.clientId, redirectUri: p.redirectUri, codeChallenge: p.codeChallenge, uid, scopes: p.scopes, resource: p.resource,
    }, CODE_TTL_MS);
    const to = new URL(p.redirectUri);
    to.searchParams.set('code', code);
    if (p.state) to.searchParams.set('state', p.state);
    return { redirect: to.href };
  }

  /** Email and password form. */
  async completeLogin(reqId: string, email: string, password: string): Promise<LoginResult> {
    const { p, clientName } = await this.pending(reqId);
    if (!p) return this.expired();
    let uid: string;
    try {
      uid = (await this.identity.verifyPassword(email.trim(), password)).uid;
    } catch {
      return this.page(reqId, clientName, 401, 'Email or password is not correct.');
    }
    return this.finish(reqId, p, clientName, uid);
  }

  /** Phone form, step 1: text a code. */
  async sendPhoneCode(reqId: string, phone: string, clientIp: string): Promise<LoginResult> {
    const { p, clientName } = await this.pending(reqId);
    if (!p) return this.expired();
    if (!this.identity.phone) return this.page(reqId, clientName, 400, 'Sign-in by text message is not available. Use your email.');
    try {
      const r = await this.identity.phone.send(phone, clientIp);
      return this.page(reqId, clientName, 200, undefined, r.phone);
    } catch (e) {
      return this.page(reqId, clientName, 400, otpError(e));
    }
  }

  /** Phone form, step 2: check the code. */
  async verifyPhoneCode(reqId: string, phone: string, code: string, clientIp: string): Promise<LoginResult> {
    const { p, clientName } = await this.pending(reqId);
    if (!p) return this.expired();
    if (!this.identity.phone) return this.page(reqId, clientName, 400, 'Sign-in by text message is not available. Use your email.');
    let uid: string;
    try {
      uid = (await this.identity.phone.verify(phone, code.trim(), clientIp)).uid;
    } catch (e) {
      return this.page(reqId, clientName, 401, otpError(e), phone);
    }
    return this.finish(reqId, p, clientName, uid);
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
    if (!u || u.disabled || !isConfirmed(u)) throw new InvalidGrantError('Account is no longer active');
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
