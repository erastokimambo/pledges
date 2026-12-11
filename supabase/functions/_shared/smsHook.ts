// Supabase Auth "Send SMS" hook: Supabase makes the sign-in code, we text it through Beem (sender "Mdala")
// with the keys a super admin saved. Replaces the hand-made OTP code in server/src/otp.js; Supabase now
// keeps the code, its expiry, wrong-try limits and resend limits.
// Hook docs: https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook
import type { Send, Settings } from './providers.ts';

/** The text: one SMS, with the domain-bound line last so phones offer the code above the keyboard (and WebOTP). */
export function smsText(code: string, host?: string): string {
  const line = `${code} is your Pledges sign-in code. It expires in 10 minutes. Never share it.`;
  return host ? `${line}\n\n@${host} #${code}` : line;
}

export interface HookDeps {
  /** Checks the Standard Webhooks signature and returns the parsed payload; throws when it is not from Supabase. */
  verify(payload: string, headers: Record<string, string>): unknown;
  settings(): Promise<Settings>;
  send: Send;
  host?: string;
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
    try {
      await deps.send(await deps.settings(), { phone, body: smsText(otp, deps.host) });
    } catch (e) {
      console.error(`sign-in text to ${String(phone).slice(0, 6)}… failed: ${(e as Error)?.message ?? e}`);
      return hookError(502, 'The text did not go out');
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
