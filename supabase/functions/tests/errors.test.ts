import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import { adminHandler } from '../_shared/admin.ts';
import { errorLogFor, newRef, sendErrorAlert, serverFailure, type ServerError } from '../_shared/errors.ts';
import { smsHookHandler } from '../_shared/smsHook.ts';
import type { AuthUser, Store } from '../_shared/store.ts';

const ADMIN: AuthUser = { id: 'admin-1', email: 'kimambo.erasto@gmail.com', email_confirmed_at: '2026-12-01T00:00:00Z' };
const quiet = () => { const e = console.error; console.error = () => {}; return () => { console.error = e; }; };

Deno.test('support references: six readable characters', () => {
  for (let i = 0; i < 50; i++) assertMatch(newRef(), /^[A-HJ-NP-Z2-9]{6}$/);
});

Deno.test('serverFailure: logs under a reference and never throws, even when the list is down', async () => {
  const done = quiet();
  try {
    const got: ServerError[] = [];
    const ref = await serverFailure((x) => { got.push(x); return Promise.resolve(); }, new Error('boom'), 'GET /x', 'Thing failed', 'u1');
    assertEquals(got.length, 1);
    assertEquals(got[0].ref, ref);
    assertEquals([got[0].message, got[0].action, got[0].userId], ['Thing failed', 'GET /x', 'u1']);
    assert(got[0].raw.includes('boom'));
    const ref2 = await serverFailure(() => Promise.reject(new Error('db down')), 'x', 'GET /y');
    assertMatch(ref2, /^[A-Z0-9]{6}$/);
  } finally { done(); }
});

Deno.test('errorLogFor calls record_server_error with the reason', async () => {
  const calls: [string, Record<string, unknown>][] = [];
  await errorLogFor({ rpc: (fn, args) => { calls.push([fn, args]); return Promise.resolve({ error: null }); } })(
    { message: 'm', action: 'a', ref: 'ABCDEF', raw: 'r', userId: null });
  assertEquals(calls, [['record_server_error', { p_message: 'm', p_action: 'a', p_ref: 'ABCDEF', p_raw: 'r', p_user_id: null }]]);
});

Deno.test('admin: an unexpected failure answers with a support reference and records it', async () => {
  const done = quiet();
  try {
    const got: ServerError[] = [];
    const store = { allIntegrations: () => Promise.reject(new Error('db exploded')) } as unknown as Store;
    const h = adminHandler({
      store, key: () => new Uint8Array(32), userFor: () => Promise.resolve(ADMIN), origins: ['*'],
      logError: (x) => { got.push(x); return Promise.resolve(); },
    });
    const r = await h(new Request('https://x.supabase.co/functions/v1/admin/integrations', { headers: { Authorization: 'Bearer t' } }));
    assertEquals(r.status, 500);
    const body = await r.json();
    assertEquals(body.error, 'Server error');
    assertMatch(body.ref, /^[A-Z0-9]{6}$/);
    assertEquals(got[0].ref, body.ref);
    assertEquals(got[0].action, 'GET /admin/integrations');
    assertEquals(got[0].userId, 'admin-1');
    assert(got[0].raw.includes('db exploded'));
  } finally { done(); }
});

Deno.test('sign-in hook: a text that did not go out is recorded, without the code', async () => {
  const done = quiet();
  try {
    const got: ServerError[] = [];
    const h = smsHookHandler({
      verify: (p) => JSON.parse(p), settings: () => Promise.resolve({}),
      send: () => Promise.reject(new Error('Beem refused 654321: bad sender')),
      logError: (x) => { got.push(x); return Promise.resolve(); },
    });
    const body = JSON.stringify({ user: { phone: '255712345678' }, sms: { otp: '654321' } });
    assertEquals((await h(new Request('https://x', { method: 'POST', body }))).status, 502);
    assertEquals(got.length, 1);
    assertEquals(got[0].message, "A sign-in code text didn't go out");
    assert(!got[0].raw.includes('654321') && !got[0].action.includes('345678'));
    assert(got[0].raw.includes('bad sender'));
  } finally { done(); }
});

Deno.test('error alert: texts what the database hands out, and never throws', async () => {
  const done = quiet();
  try {
    const sent: { phone: string; body: string }[] = [];
    const send = (m: { phone: string; body: string }) => { sent.push(m); return Promise.resolve(); };
    assertEquals(await sendErrorAlert(() => Promise.resolve(null), send), false);
    assertEquals(await sendErrorAlert(() => Promise.resolve({ phone: '+255712000111', body: 'Pledges error: x' }), send), true);
    assertEquals(sent, [{ phone: '+255712000111', body: 'Pledges error: x' }]);
    assertEquals(await sendErrorAlert(() => Promise.resolve({ phone: '1', body: 'x' }), () => Promise.reject(new Error('no keys'))), false);
    assertEquals(await sendErrorAlert(() => Promise.reject(new Error('db')), send), false);
  } finally { done(); }
});
