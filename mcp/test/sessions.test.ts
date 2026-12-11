import { describe, expect, it } from 'vitest';
import { Sessions } from '../src/sessions';
import type { SignedIn } from '../src/firebase';
import { COMMITTEE, memoryStore } from './helpers';

describe('hosted sessions', () => {
  it('signs each user in once, as that user, and closes idle sessions', async () => {
    let t = 0;
    const minted: string[] = [];
    const closed: string[] = [];
    const sessions = new Sessions(
      async (uid) => { minted.push(uid); return `token-for-${uid}`; },
      async (token) => {
        const uid = token.replace('token-for-', '');
        return { ctx: { store: memoryStore(), user: { ...COMMITTEE, uid }, appUrl: '' }, close: async () => { closed.push(uid); } } as unknown as SignedIn;
      },
      () => t,
    );
    expect((await sessions.ctxFor('a')).user.uid).toBe('a');
    await sessions.ctxFor('a');
    await sessions.ctxFor('b');
    expect(minted).toEqual(['a', 'b']);
    t = 16 * 60 * 1000;
    await sessions.ctxFor('b');
    await sessions.sweep();
    expect(closed).toEqual(['a']);
    expect(sessions.size).toBe(1);
    await sessions.closeAll();
  });

  it('refuses a session that signed in as someone else', async () => {
    const sessions = new Sessions(async () => 'x', async () => ({ ctx: { user: { ...COMMITTEE, uid: 'other' } }, close: async () => undefined }) as unknown as SignedIn);
    await expect(sessions.ctxFor('a')).rejects.toThrow(/wrong user/);
    await sessions.closeAll();
  });
});
