// Supabase Auth error codes mapped to the messages the app already has.
// Kept free of app imports so the MCP server can use it too.

type AuthErr = { code?: string; status?: number; name?: string } | null | undefined;

/** Supabase error code -> the Firebase-style code Login.tsx understands. */
export function emailCode(e: AuthErr): string {
  const c = e?.code ?? '';
  if (c === 'invalid_credentials' || c === 'user_not_found') return 'auth/invalid-credential';
  if (c === 'user_already_exists' || c === 'email_exists') return 'auth/email-already-in-use';
  if (c === 'weak_password') return 'auth/weak-password';
  if (c === 'email_address_invalid' || c === 'validation_failed') return 'auth/invalid-email';
  if (c.startsWith('over_') || e?.status === 429) return 'auth/too-many-requests';
  if (c === 'email_not_confirmed') return 'auth/email-not-confirmed';
  return 'auth/other';
}

/** Supabase error code -> key under auth.otpErrors. */
export function otpCode(e: AuthErr): string {
  const c = e?.code ?? '';
  if (e?.name === 'AuthRetryableFetchError') return 'network';
  if (c === 'over_sms_send_rate_limit') return 'wait';
  if (c === 'sms_send_failed' || c === 'hook_timeout' || c.startsWith('hook_')) return 'send_failed';
  if (c === 'otp_expired' || c === 'invalid_credentials') return 'wrong_code';
  if (c === 'validation_failed') return 'bad_phone';
  if (c.startsWith('over_') || e?.status === 429) return 'too_many_requests';
  return 'server';
}
