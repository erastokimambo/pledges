// Encryption for integration keys and TOTP checks for super admin 2FA.
// Same formats as the old server/src/crypto.js, so nothing needs re-entering if keys move across.
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

/** An encrypted value. `at` is when it was saved (ISO time; missing on values saved before Dec 2026). */
export type Box = { iv: string; tag: string; data: string; last4: string; at?: string };

/** MASTER_KEY: 32 random bytes, base64 (openssl rand -base64 32). An Edge Function secret. */
export function masterKey(b64: string | undefined): Uint8Array {
  const k = Buffer.from(b64 ?? '', 'base64');
  if (k.length !== 32) throw new Error('MASTER_KEY must be 32 bytes, base64-encoded');
  return k;
}

export function encrypt(key: Uint8Array, plain: string): Box {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64'), last4: String(plain).slice(-4) };
}

export function decrypt(key: Uint8Array, box: Box): string {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
}

export const mask = (box: Box | undefined) => '••••' + (box?.last4 ?? '');

// ---- TOTP (RFC 6238), works with Google Authenticator / Authy ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(s: string): Buffer {
  let bits = '';
  for (const ch of s.replace(/=+$/, '').toUpperCase().replace(/\s/g, '')) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error('bad base32');
    bits += v.toString(2).padStart(5, '0');
  }
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

export function base32Encode(buf: Uint8Array): string {
  let bits = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}

/** A new authenticator secret (160 bits, base32). */
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function totp(secretB32: string, time = Date.now(), step = 30): string {
  const counter = Math.floor(time / 1000 / step);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 0xf;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

/** Accepts the current code and one step either side for clock drift. */
export function verifyTotp(secretB32: string, code: unknown, time = Date.now()): boolean {
  const c = String(code ?? '');
  if (!/^\d{6}$/.test(c)) return false;
  return [-30_000, 0, 30_000].some((d) => crypto.timingSafeEqual(Buffer.from(totp(secretB32, time + d)), Buffer.from(c)));
}
