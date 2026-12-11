import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOtp, mountOtp, normalizePhone, smsText, limiter, GAP_MS } from './otp.js';

function setup() {
  let clock = 1_000_000_000_000;
  const recs = new Map(), texts = [], made = new Set();
  let failToken = false;
  const otp = createOtp({
    secret: 'test-secret',
    now: () => clock,
    store: { get: async (p) => recs.get(p) ?? null, set: async (p, r) => { recs.set(p, r); } },
    send: async (phone, body) => { texts.push({ phone, body }); },
    tokenFor: async (phone) => {
      if (failToken) throw new Error('boom');
      const isNew = !made.has(phone); made.add(phone);
      return { token: `token-for-${phone}`, isNew };
    },
  });
  const codeIn = () => texts.at(-1).body.match(/\d{6}/)[0];
  return { otp, recs, texts, codeIn, tick: (ms) => { clock += ms; }, setFailToken: (v) => { failToken = v; } };
}

test('normalizes Tanzanian mobiles only', () => {
  assert.equal(normalizePhone('0712 345 678'), '+255712345678');
  assert.equal(normalizePhone('+255 654 123 456'), '+255654123456');
  assert.equal(normalizePhone('712345678'), '+255712345678');
  assert.equal(normalizePhone('00255712345678'), '+255712345678');
  assert.equal(normalizePhone('0222 123 456'), null);   // landline
  assert.equal(normalizePhone('12345'), null);
});

test('the text ends with the domain-bound line for autofill', () => {
  assert.equal(smsText('123456', 'pledges-8xs.pages.dev').split('\n').at(-1), '@pledges-8xs.pages.dev #123456');
  assert.ok(!smsText('123456', null).includes('@'));
});

test('a code is texted and only its hash is kept', async () => {
  const s = setup();
  const r = await s.otp.sendCode('0712 345 678', 'example.com');
  assert.equal(r.phone, '+255712345678');
  const code = s.codeIn(), rec = s.recs.get('+255712345678');
  assert.ok(rec.hash && !JSON.stringify(rec).includes(code));
  assert.equal(s.texts.at(-1).phone, '+255712345678');
});

test('asking again within a minute is refused with the wait; five an hour at most', async () => {
  const s = setup();
  await s.otp.sendCode('0712345678');
  await assert.rejects(s.otp.sendCode('0712345678'), (e) => e.status === 429 && e.message === 'wait' && e.wait === 60);
  for (let i = 0; i < 4; i++) { s.tick(GAP_MS); await s.otp.sendCode('0712345678'); }
  s.tick(GAP_MS);
  await assert.rejects(s.otp.sendCode('0712345678'), { message: 'too_many_sends' });
});

test('a wrong code counts a try; the right one signs in once', async () => {
  const s = setup();
  await s.otp.sendCode('0712345678');
  const code = s.codeIn(), wrong = code === '000000' ? '111111' : '000000';
  await assert.rejects(s.otp.verifyCode('0712345678', wrong), { message: 'wrong_code' });
  const r = await s.otp.verifyCode('0712345678', code);
  assert.deepEqual(r, { customToken: 'token-for-+255712345678', isNew: true, phone: '+255712345678' });
  await assert.rejects(s.otp.verifyCode('0712345678', code), { message: 'expired' });
});

test('five wrong tries lock the code', async () => {
  const s = setup();
  await s.otp.sendCode('0712345678');
  const code = s.codeIn(), wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) await assert.rejects(s.otp.verifyCode('0712345678', wrong), { message: 'wrong_code' });
  await assert.rejects(s.otp.verifyCode('0712345678', wrong), { message: 'too_many_tries' });
  await assert.rejects(s.otp.verifyCode('0712345678', code), { message: 'too_many_tries' });
});

test('a code expires after 10 minutes', async () => {
  const s = setup();
  await s.otp.sendCode('0712345678');
  s.tick(10 * 60_000 + 1);
  await assert.rejects(s.otp.verifyCode('0712345678', s.codeIn()), { message: 'expired' });
});

test('a sign-in failure after a right code keeps the code usable', async () => {
  const s = setup();
  await s.otp.sendCode('0712345678');
  s.setFailToken(true);
  await assert.rejects(s.otp.verifyCode('0712345678', s.codeIn()), (e) => e.status === 502);
  s.setFailToken(false);
  assert.equal((await s.otp.verifyCode('0712345678', s.codeIn())).customToken, 'token-for-+255712345678');
});

test('routes answer with error codes and limit per visitor', async () => {
  const s = setup(), routes = {};
  mountOtp({ post: (p, h) => { routes[p] = h; } }, { otp: s.otp, allow: limiter(), origins: ['https://ok.example'] });
  const call = async (path, body, origin) => {
    let status = 200, out;
    const res = { status(c) { status = c; return this; }, json(x) { out = x; } };
    await routes[path]({ body, headers: { origin, 'x-forwarded-for': '1.2.3.4' }, socket: {} }, res);
    return { status, out };
  };
  const a = await call('/auth/otp/send', { phone: '0712345678' }, 'https://ok.example');
  assert.equal(a.status, 200);
  assert.ok(s.texts.at(-1).body.endsWith('@ok.example #' + s.codeIn()));
  const b = await call('/auth/otp/send', { phone: 'nope' });
  assert.deepEqual(b, { status: 400, out: { error: 'bad_phone' } });
  const c = await call('/auth/otp/verify', { phone: '0712345678', code: s.codeIn() });
  assert.equal(c.out.customToken, 'token-for-+255712345678');
});
