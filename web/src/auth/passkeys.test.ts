import { describe, expect, it } from 'vitest';
import { deviceName, passkeyCode } from './errors';

describe('passkeyCode', () => {
  it('treats a closed or refused browser prompt as cancelled', () => {
    expect(passkeyCode({ code: 'ERROR_CEREMONY_ABORTED' })).toBe('cancelled');
    expect(passkeyCode({ name: 'NotAllowedError' })).toBe('cancelled');
    expect(passkeyCode({ code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', cause: { name: 'NotAllowedError' } })).toBe('cancelled');
  });
  it('maps Supabase passkey errors', () => {
    expect(passkeyCode({ code: 'passkey_disabled' })).toBe('off');
    expect(passkeyCode({ code: 'webauthn_credential_exists' })).toBe('exists');
    expect(passkeyCode({ code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' })).toBe('exists');
    expect(passkeyCode({ code: 'webauthn_credential_not_found' })).toBe('unknown');
    expect(passkeyCode({ code: 'webauthn_challenge_expired' })).toBe('expired');
    expect(passkeyCode({ code: 'too_many_passkeys' })).toBe('too_many');
    expect(passkeyCode({ code: 'email_not_confirmed' })).toBe('unconfirmed');
    expect(passkeyCode({ code: 'ERROR_INVALID_RP_ID' })).toBe('domain');
    expect(passkeyCode({ name: 'AuthRetryableFetchError' })).toBe('network');
    expect(passkeyCode({ status: 429 })).toBe('too_many_requests');
    expect(passkeyCode(new Error('x'))).toBe('other');
  });
});

describe('deviceName', () => {
  it('names common devices', () => {
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('Android');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows');
    expect(deviceName('curl/8')).toBe('');
  });
});
