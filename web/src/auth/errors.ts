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

type PasskeyErr = { code?: string; status?: number; name?: string; cause?: unknown } | null | undefined;

/** Supabase / browser passkey failure -> key under passkeys.errors. */
export function passkeyCode(e: PasskeyErr): string {
  const c = e?.code ?? '';
  const causeName = (e?.cause as { name?: string } | undefined)?.name ?? '';
  if (e?.name === 'AuthRetryableFetchError') return 'network';
  if (c === 'ERROR_CEREMONY_ABORTED' || e?.name === 'NotAllowedError' || e?.name === 'AbortError' || causeName === 'NotAllowedError' || causeName === 'AbortError') return 'cancelled';
  if (c === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || c === 'webauthn_credential_exists') return 'exists';
  if (c === 'ERROR_INVALID_DOMAIN' || c === 'ERROR_INVALID_RP_ID' || e?.name === 'SecurityError') return 'domain';
  if (c === 'passkey_disabled') return 'off';
  if (c === 'too_many_passkeys') return 'too_many';
  if (c === 'webauthn_credential_not_found') return 'unknown';
  if (c === 'webauthn_challenge_expired' || c === 'webauthn_challenge_not_found') return 'expired';
  if (c === 'email_not_confirmed' || c === 'phone_not_confirmed') return 'unconfirmed';
  if (c === 'user_banned') return 'banned';
  if (c.startsWith('over_') || e?.status === 429) return 'too_many_requests';
  return 'other';
}

/** A short name for the device a passkey was made on, from the browser's user agent. */
export function deviceName(ua: string): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}
