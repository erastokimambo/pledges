import { assertEquals } from 'jsr:@std/assert@1';
import { runSendJob, sameSecret, type Claimed } from '../_shared/sendJob.ts';
import type { Send } from '../_shared/providers.ts';

const msg = (id: string, extra: Partial<Claimed> = {}): Claimed => ({
  id, event_id: 'ev1', event_name: 'Harusi', channel: 'sms', kind: 'reminder', body: `Habari ${id}`,
  phone: '0712000000', opted_out: false, credits: 1, ...extra,
});

function fakeDb(queue: Claimed[]) {
  const finished: Record<string, { ok: boolean; error?: string }> = {};
  const claims: string[][] = [];
  return {
    finished, claims,
    claim: (channels: string[], limit: number) => {
      claims.push(channels);
      const picked = queue.filter((m) => channels.includes(m.channel)).slice(0, limit);
      for (const m of picked) queue.splice(queue.indexOf(m), 1);
      return Promise.resolve(picked);
    },
    finish: (id: string, ok: boolean, error?: string) => { finished[id] = { ok, error }; return Promise.resolve(); },
  };
}

const KEYS = { apiKey: 'k', secretKey: 's' };

Deno.test('send job: sends queued SMS in batches and records each outcome', async () => {
  const db = fakeDb([msg('m1'), msg('m2'), msg('m3', { phone: '' }), msg('m4', { opted_out: true }), msg('m5'), msg('w1', { channel: 'whatsapp' })]);
  const to: string[] = [];
  const sms: Send = ({ apiKey }, { phone, body }) => { assertEquals(apiKey, 'k'); to.push(`${phone}:${body}`); return Promise.resolve(); };
  const out = await runSendJob({ ...db, channels: ['sms'], providers: { sms }, settingsFor: () => Promise.resolve(KEYS), batch: 2 });
  assertEquals(out, { sent: 3, failed: 2, skipped: [] });
  assertEquals(to.length, 3);
  assertEquals(db.finished.m3, { ok: false, error: 'contact has no phone number' });
  assertEquals(db.finished.m4, { ok: false, error: 'contact opted out' });
  assertEquals(db.finished.w1, undefined, 'WhatsApp is not claimed when not enabled');
  assertEquals(db.claims.every((c) => c.join() === 'sms'), true);
});

Deno.test('send job: provider errors fail the message (which refunds it) and the rest still go', async () => {
  const db = fakeDb([msg('m1'), msg('m2')]);
  const sms: Send = (_s, { body }) => body.endsWith('m1') ? Promise.reject(new Error('Beem SMS 200 code 111: Invalid Sender Id')) : Promise.resolve();
  const out = await runSendJob({ ...db, channels: ['sms'], providers: { sms }, settingsFor: () => Promise.resolve(KEYS) });
  assertEquals(out.sent, 1);
  assertEquals(db.finished.m1, { ok: false, error: 'Beem SMS 200 code 111: Invalid Sender Id' });
});

Deno.test('send job: without keys nothing is claimed, so messages stay queued', async () => {
  const db = fakeDb([msg('m1')]);
  const out = await runSendJob({ ...db, channels: ['sms', 'whatsapp'], providers: { sms: () => Promise.resolve() }, settingsFor: () => Promise.resolve({}) });
  assertEquals(out, { sent: 0, failed: 0, skipped: ['sms', 'whatsapp'] });
  assertEquals(db.claims.length, 0);
});

Deno.test('send job: stops claiming when its time budget is used', async () => {
  const db = fakeDb([msg('m1'), msg('m2'), msg('m3')]);
  let t = 0;
  const out = await runSendJob({
    ...db, channels: ['sms'], providers: { sms: () => { t += 1000; return Promise.resolve(); } },
    settingsFor: () => Promise.resolve(KEYS), batch: 1, budgetMs: 1500, now: () => t,
  });
  assertEquals(out.sent, 2);
});

Deno.test('job secret comparison', () => {
  assertEquals(sameSecret('abc', 'abc'), true);
  assertEquals(sameSecret('abc', 'abd'), false);
  assertEquals(sameSecret('abc', 'abcd'), false);
  assertEquals(sameSecret(null, 'abc'), false);
  assertEquals(sameSecret('abc', undefined), false);
  assertEquals(sameSecret('', ''), false);
});

Deno.test('send job: SMS goes through the gateway router and records which gateway sent it', async () => {
  const db = fakeDb([msg('m1'), msg('m2')]);
  const via: Record<string, string | undefined> = {};
  let flushed = false;
  const out = await runSendJob({
    ...db,
    finish: (id, ok, error, gw) => { via[id] = gw; return db.finish(id, ok, error); },
    channels: ['sms'], providers: {}, settingsFor: () => Promise.resolve({}),
    sms: {
      canSend: () => Promise.resolve(true),
      send: ({ body }) => body.endsWith('m2') ? Promise.reject(new Error('Beem SMS 401; NextSMS 401')) : Promise.resolve({ gateway: 'nextsms' }),
      flush: () => { flushed = true; return Promise.resolve(); },
    },
  });
  assertEquals(out, { sent: 1, failed: 1, skipped: [] });
  assertEquals(via, { m1: 'nextsms', m2: undefined });
  assertEquals(db.finished.m2, { ok: false, error: 'Beem SMS 401; NextSMS 401' });
  assertEquals(flushed, true);
  // No gateway with keys: SMS stays queued.
  const idle = await runSendJob({ ...fakeDb([msg('m3')]), channels: ['sms'], providers: {}, settingsFor: () => Promise.resolve({}),
    sms: { canSend: () => Promise.resolve(false), send: () => Promise.reject(new Error('x')), flush: () => Promise.resolve() } });
  assertEquals(idle, { sent: 0, failed: 0, skipped: ['sms'] });
});
