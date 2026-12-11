// Hosted mode: one Firebase client session per user, signed in with a custom token.
// firebase-admin is used only to mint that token (and to look up the account); every data
// read and write goes through the client SDK as the user, so firestore.rules still apply.

import type { Ctx } from './context';
import type { SignedIn } from './firebase';

const IDLE_MS = 15 * 60 * 1000;

export class Sessions {
  private live = new Map<string, { s: Promise<SignedIn>; last: number }>();
  private timer: NodeJS.Timeout;

  constructor(
    private mintToken: (uid: string) => Promise<string>,
    private signIn: (customToken: string) => Promise<SignedIn>,
    private now = () => Date.now(),
  ) {
    this.timer = setInterval(() => void this.sweep(), 60_000);
    this.timer.unref();
  }

  async ctxFor(uid: string): Promise<Ctx> {
    let e = this.live.get(uid);
    if (!e) {
      const s = this.mintToken(uid).then((t) => this.signIn(t));
      e = { s, last: this.now() };
      this.live.set(uid, e);
      s.catch(() => this.live.delete(uid));
    }
    e.last = this.now();
    const signed = await e.s;
    if (signed.ctx.user.uid !== uid) throw new Error('Signed in as the wrong user');
    return signed.ctx;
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
