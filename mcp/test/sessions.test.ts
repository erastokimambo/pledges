import { describe, expect, it } from 'vitest';
import { Sessions } from '../src/sessions';
import type { SignedIn } from '../src/supabase';
import { userOf } from '../src/supabase';
import { memoryKv, sessionStorageFor } from '../src/kv';
import { COMMITTEE, memoryStore } from './helpers';

const fake = (uid: string, closed: string[]) =>
  ({ ctx: { store: memoryStore(), user: { ...COMMITTEE, uid }, appUrl: '' }, close: async () => { closed.push(uid); } }) as unknown as SignedIn;

describe('hosted sessions', () => {
  it('opens each person once, as that person, and closes idle sessions', async () => {
    let t = 0;
    const opened: string[] = [];
    const closed: string[] = [];
    const sessions = new Sessions(async (uid) => { opened.push(uid); return fake(uid, closed); }, () => t);
    expect((await sessions.ctxFor('a')).user.uid).toBe('a');
    await sessions.ctxFor('a');
    await sessions.ctxFor('b');
    expect(opened).toEqual(['a', 'b']);
    t = 16 * 60 * 1000;
    await sessions.ctxFor('b');
    await sessions.sweep();
    expect(closed).toEqual(['a']);
    expect(sessions.size).toBe(1);
    await sessions.forget('b');
    expect(closed).toEqual(['a', 'b']);
    await sessions.ctxFor('b');
    expect(opened).toEqual(['a', 'b', 'b']);
    await sessions.closeAll();
  });

  it('refuses a session that signed in as someone else', async () => {
    const sessions = new Sessions(async () => fake('other', []));
    await expect(sessions.ctxFor('a')).rejects.toThrow(/wrong user/);
    await sessions.closeAll();
  });

  it('keeps each person\'s Supabase session under their own id, with an expiry', async () => {
    let t = 0;
    const kv = memoryKv(() => t);
    const a = sessionStorageFor(kv, 'a', 1000), b = sessionStorageFor(kv, 'b', 1000);
    await a.setItem('sb-x-auth-token', '{"access_token":"A"}');
    expect(await a.getItem('sb-x-auth-token')).toBe('{"access_token":"A"}');
    expect(await b.getItem('sb-x-auth-token')).toBeNull();
    t = 2000;
    expect(await a.getItem('sb-x-auth-token')).toBeNull();
  });
});

describe('Supabase users', () => {
  const base = { id: 'u1', aud: 'authenticated', app_metadata: {}, created_at: '' };
  it('a confirmed super admin email', () => {
    expect(userOf({ ...base, email: 'Kimambo.Erasto@gmail.com', email_confirmed_at: 'x', user_metadata: { name: 'Era' } } as never))
      .toEqual({ uid: 'u1', email: 'kimambo.erasto@gmail.com', phone: '', name: 'Era', emailVerified: true, verified: true, superAdmin: true });
  });
  it('an unconfirmed admin email is neither verified nor admin', () => {
    const u = userOf({ ...base, email: 'kimambo.erasto@gmail.com', user_metadata: {} } as never);
    expect([u.verified, u.superAdmin]).toEqual([false, false]);
  });
  it('a phone account', () => {
    expect(userOf({ ...base, phone: '255712345678', phone_confirmed_at: 'x', user_metadata: {} } as never))
      .toMatchObject({ phone: '+255712345678', name: '+255712345678', verified: true, superAdmin: false });
  });
});
