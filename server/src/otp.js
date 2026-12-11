// Sign-in by text code, ported from The Table (server/otp.js) with the autofill line from Mifumo (OneTimeCode.php).
// - Codes go out by SMS through the same gateway as event messages (Beem Africa, sender ID from the admin keys),
//   not Firebase phone auth.
// - A 6-digit code is kept only as a keyed hash, lasts 10 minutes and allows 5 wrong tries.
// - Sends are limited per number (one a minute, five an hour) and per visitor (by IP).
// - A right code signs in the number's Firebase account with a custom token, creating the account the first time.
//   The account carries the number as its phoneNumber, so ID tokens have a phone_number claim that firestore.rules
//   accepts in place of a verified email.
// - The code is used up only after the sign-in behind it worked, so a server error never burns a right code.
// - The text ends with "@<site> #123456" so iPhone and Android offer the code above the keyboard on that site only,
//   and Android Chrome can read it in by itself (WebOTP).
import crypto from 'node:crypto';

export const TTL_MS = 10 * 60_000;
export const MAX_TRIES = 5;
export const GAP_MS = 60_000;
export const PER_HOUR = 5;

/** +255XXXXXXXXX for a Tanzanian mobile (06x/07x), otherwise null. Same rules as web/src/domain/phone.ts. */
export function normalizePhone(input) {
  if (!input) return null;
  let d = String(input).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0') && d.length === 10) d = '255' + d.slice(1);
  else if (d.length === 9) d = '255' + d;
  return /^255[67]\d{8}$/.test(d) ? '+' + d : null;
}

/** The sign-in text: short enough for one SMS, with the domain-bound line last (it must be the last line). */
export function smsText(code, host) {
  const line = `${code} is your Pledges sign-in code. It expires in 10 minutes. Never share it.`;
  return host ? `${line}\n\n@${host} #${code}` : line;
}

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** In-memory limiter per key (per Cloud Run instance; the per-number limits are kept in Firestore). */
export function limiter(now = Date.now) {
  const hits = new Map();
  return (key, max, windowMs) => {
    const t = now(), list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (list.length >= max) { hits.set(key, list); return false; }
    list.push(t); hits.set(key, list);
    return true;
  };
}

class OtpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * store: { get(phone) -> record|null, set(phone, record) }   (Firestore collection otpCodes in production)
 * send(phone, body) -> Promise                                (the SMS provider with the admin's keys)
 * tokenFor(phone) -> Promise<{ token, isNew }>                (firebase-admin custom token)
 * secret: string used to key the hashes
 */
export function createOtp({ store, send, tokenFor, secret, now = Date.now }) {
  if (!secret) throw new Error('OTP secret missing');
  const digest = (phone, code) => crypto.createHmac('sha256', secret).update(`otp:${phone}:${code}`).digest('hex');

  async function sendCode(rawPhone, host) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new OtpError(400, 'bad_phone');
    const t = now(), prev = await store.get(phone);
    const sends = (prev?.sends ?? []).filter((x) => t - x < 3_600_000);
    if (sends.length && t - sends.at(-1) < GAP_MS) {
      const e = new OtpError(429, 'wait'); e.wait = Math.ceil((GAP_MS - (t - sends.at(-1))) / 1000); throw e;
    }
    if (sends.length >= PER_HOUR) throw new OtpError(429, 'too_many_sends');
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await store.set(phone, { hash: digest(phone, code), exp: t + TTL_MS, tries: 0, sends: [...sends, t] });
    try { await send(phone, smsText(code, host)); }
    catch (x) {
      console.error(`OTP text to ${phone.slice(0, 7)}… failed: ${x?.message ?? x}`);
      throw new OtpError(424, 'send_failed');
    }
    return { phone, wait: GAP_MS / 1000 };
  }

  async function verifyCode(rawPhone, rawCode) {
    const phone = normalizePhone(rawPhone), code = String(rawCode ?? '').replace(/\D/g, '');
    if (!phone || code.length !== 6) throw new OtpError(400, 'bad_code');
    const rec = await store.get(phone);
    if (!rec?.hash || now() > rec.exp) throw new OtpError(400, 'expired');
    if (rec.tries >= MAX_TRIES) throw new OtpError(429, 'too_many_tries');
    if (!same(rec.hash, digest(phone, code))) {
      await store.set(phone, { ...rec, tries: rec.tries + 1 });
      throw new OtpError(400, rec.tries + 1 >= MAX_TRIES ? 'too_many_tries' : 'wrong_code');
    }
    let t;
    try { t = await tokenFor(phone); }
    catch (x) {
      console.error(`OTP sign-in for ${phone.slice(0, 7)}… failed: ${x?.code ?? ''} ${x?.message ?? x}`);
      throw new OtpError(502, 'signin_failed');   // the code stays usable
    }
    await store.set(phone, { sends: rec.sends ?? [] });   // used up
    return { customToken: t.token, isNew: !!t.isNew, phone };
  }

  return { sendCode, verifyCode };
}

/** Express routes. `allow(req, bucket, max, windowMs)` limits per visitor. Errors answer { error: <code>, wait? }. */
export function mountOtp(app, { otp, allow, origins = [] }) {
  const ip = (req) => String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket?.remoteAddress || '';
  const host = (req) => {
    const o = req.headers.origin;
    if (!o || !origins.includes(o)) return null;
    try { return new URL(o).host; } catch { return null; }
  };
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (x) {
      if (x instanceof OtpError) return res.status(x.status).json({ error: x.message, ...(x.wait ? { wait: x.wait } : {}) });
      console.error(x);
      res.status(500).json({ error: 'server' });
    }
  };
  app.post('/auth/otp/send', handle(async (req) => {
    if (!allow(`send:${ip(req)}`, 10, 3_600_000)) throw new OtpError(429, 'too_many_requests');
    return otp.sendCode(req.body?.phone, host(req));
  }));
  app.post('/auth/otp/verify', handle(async (req) => {
    if (!allow(`verify:${ip(req)}`, 30, 3_600_000)) throw new OtpError(429, 'too_many_requests');
    return otp.verifyCode(req.body?.phone, req.body?.code);
  }));
}
