import { describe, expect, it } from 'vitest';
import { cleanSecretName, missingRequired, PROVIDER_SPECS, SECRET_NAME, secretRows, specFor } from './secretSpecs';

describe('integration secrets list', () => {
  const sms = specFor('sms')!;

  it('lists required, then optional, then extra secrets A–Z', () => {
    const rows = secretRows(sms, {
      ZETA: { mask: '••••1111', updatedAt: null },
      apiKey: { mask: '••••9999', updatedAt: '2026-12-12T09:00:00.000Z' },
      ALPHA: { mask: '••••2222', updatedAt: null },
    });
    expect(rows.map((r) => r.key)).toEqual(['apiKey', 'secretKey', 'senderId', 'endpoint', 'ALPHA', 'ZETA']);
    expect(rows.map((r) => r.required)).toEqual([true, true, false, false, false, false]);
    expect(rows[0].saved?.mask).toBe('••••9999');
    expect(rows[4].known).toBe(false);
  });

  it('names the required secrets still missing', () => {
    expect(missingRequired(sms)).toEqual(['apiKey', 'secretKey']);
    expect(missingRequired(sms, { apiKey: { mask: '••••1', updatedAt: null } })).toEqual(['secretKey']);
    expect(missingRequired(sms, { apiKey: { mask: 'x', updatedAt: null }, secretKey: { mask: 'y', updatedAt: null } })).toEqual([]);
  });

  it('checks and cleans names like the server does', () => {
    expect(SECRET_NAME.test('CALLBACK_TOKEN')).toBe(true);
    expect(SECRET_NAME.test('1abc')).toBe(false);
    expect(SECRET_NAME.test('bad name')).toBe(false);
    expect(cleanSecretName(' callback-token v2! ')).toBe('callback_token_v2');
  });

  it('Beem needs API key and secret key; sender and endpoint are optional', () => {
    expect(sms.secrets.filter((s) => s.required).map((s) => s.key)).toEqual(['apiKey', 'secretKey']);
    expect(PROVIDER_SPECS.map((p) => p.id)).toEqual(['sms', 'nextsms', 'whatsapp', 'payments']);
    expect(specFor('nextsms')!.secrets.filter((s) => s.required).map((s) => s.key)).toEqual(['apiToken', 'senderId']);
  });
});
