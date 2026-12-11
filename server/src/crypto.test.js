import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.MASTER_KEY = crypto.randomBytes(32).toString('base64');
const { encrypt, decrypt, mask, totp, verifyTotp, base32Encode } = await import('./crypto.js');

test('encrypt/decrypt round trip, mask shows last 4 only', () => {
  const box = encrypt('sk_live_ABCDEFGH1234');
  assert.notEqual(box.data, 'sk_live_ABCDEFGH1234');
  assert.equal(decrypt(box), 'sk_live_ABCDEFGH1234');
  assert.equal(mask(box), '••••1234');
});

test('TOTP matches RFC 6238 SHA1 vector', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 59_000), '287082'); // RFC: 94287082, last 6 digits
  assert.ok(verifyTotp(secret, totp(secret, Date.now())));
  assert.ok(!verifyTotp(secret, '000000', 59_000));
  assert.ok(!verifyTotp(secret, 'abc'));
});
