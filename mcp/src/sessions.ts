// Hosted mode: one Supabase client per person, restored from the session they created when they signed
// in on our page (kept in the Kv, refreshed by supabase-js). Every read and write goes through that client
// as the person, so the database's Row-Level Security still applies.

import type { Ctx } from './context';
import type { SignedIn } from './supabase';

const IDLE_MS = 15 * 60 * 1000;

export class Sessions {
  private live = new Map<string, { s: Promise<SignedIn>; last: number }>();
  private timer: NodeJS.Timeout;

  constructor(
    private open: (uid: string) => Promise<SignedIn>,
    private now = () => Date.now(),
  ) {
    this.timer = setInterval(() => void this.sweep(), 60_000);
    this.timer.unref();
  }

  async ctxFor(uid: string): Promise<Ctx> {
    let e = this.live.get(uid);
    if (!e) {
      const s = this.open(uid);
      e = { s, last: this.now() };
      this.live.set(uid, e);
      s.catch(() => this.live.delete(uid));
    }
    e.last = this.now();
    const signed = await e.s;
    if (signed.ctx.user.uid !== uid) throw new Error('Signed in as the wrong user');
    return signed.ctx;
  }

  /** Drops a person's live session (e.g. after signing in again). */
  async forget(uid: string) {
    const e = this.live.get(uid);
    this.live.delete(uid);
    await (await e?.s.catch(() => null))?.close().catch(() => undefined);
  }

  async sweep() {
    for (const [uid, e] of this.live) {
      if (this.now() - e.last > IDLE_MS) {
        this.live.delete(uid);
        await (await e.s.catch(() => null))?.close().catch(() => undefined);
      }
    }
  }

  get size() { return this.live.size; }

  async closeAll() {
    clearInterval(this.timer);
    for (const uid of [...this.live.keys()]) {
      const e = this.live.get(uid)!;
      this.live.delete(uid);
      await (await e.s.catch(() => null))?.close().catch(() => undefined);
    }
  }
}
