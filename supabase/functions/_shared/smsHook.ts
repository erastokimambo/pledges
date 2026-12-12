// Supabase Auth "Send SMS" hook: Supabase makes the sign-in code, we text it through the SMS gateway in use
// (failing over to the next one on a clear refusal) with the keys a super admin saved. Replaces the hand-made OTP code in server/src/otp.js; Supabase now
// keeps the code, its expiry, wrong-try limits and resend limits.
// Hook docs: https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook
import type { Send, Settings } from './providers.ts';
import { serverFailure, type ErrorLog } from './errors.ts';

/** What smsRouter gives the hook: send through the gateways in order, then wait for state writes. */
export interface HookRouter { send(msg: { phone: string; body: string }): Promise<unknown>; flush(): Promise<unknown> }

/** The text: one SMS, with the domain-bound line last so phones offer the code above the keyboard (and WebOTP). */
export function smsText(code: string, host?: string): string {
  const line = `${code} is your Pledges sign-in code. It expires in 10 minutes. Never share it.`;
  return host ? `${line}\n\n@${host} #${code}` : line;
}

export interface HookDeps {
  /** Checks the Standard Webhooks signature and returns the parsed payload; throws when it is not from Supabase. */
  verify(payload: string, headers: Record<string, string>): unknown;
  /** Gateway failover (production). Tests may pass settings + send instead. */
  router?: () => HookRouter;
  settings?(): Promise<Settings>;
  send?: Send;
  host?: string;
  /** Super admin → Errors: a sign-in text that didn't go out is recorded there (and texted to the admin). */
  logError?: ErrorLog;
}

const hookError = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), { status, headers: { 'Content-Type': 'application/json' } });

export function smsHookHandler(deps: HookDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return hookError(405, 'POST only');
    const payload = await req.text();
    let data: { user?: { phone?: string }; sms?: { otp?: string } };
    try {
      data = deps.verify(payload, Object.fromEntries(req.headers)) as typeof data;
    } catch {
      return hookError(401, 'Bad signature');
    }
    const phone = data?.user?.phone, otp = data?.sms?.otp;
    if (!phone || !otp) return hookError(400, 'Missing phone or code');
    const msg = { phone, body: smsText(otp, deps.host) };
    try {
      if (deps.router) {
        const r = deps.router();
        try { await r.send(msg); } finally { await r.flush(); }
      } else {
        await deps.send!(await deps.settings!(), msg);
      }
    } catch (e) {
      // Never the whole number or the code in the log: the first digits are enough to spot a country problem.
      const why = String((e as Error)?.message ?? e).replaceAll(otp, '******');
      await serverFailure(deps.logError, why, `Sign-in code to ${String(phone).slice(0, 6)}…`, "A sign-in code text didn't go out");
      return hookError(502, 'The text did not go out');
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
