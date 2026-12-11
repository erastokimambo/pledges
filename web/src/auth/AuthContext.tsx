import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, updateProfile, signOut, signInWithCustomToken, type User as FbUser,
} from 'firebase/auth';
import { auth, MODE, store, API_URL } from '../data';
import { DEMO_USER } from '../data/seed';
import { isSuperAdminEmail } from './admins';

export interface User {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  /** +255… when the account signs in by text code. */
  phone: string;
  /** A verified email or a phone number proved by a texted code. */
  verified: boolean;
  superAdmin: boolean;
}

/** Thrown by the text-code calls; `code` is a key under auth.otpErrors in i18n. */
export class OtpError extends Error {
  code: string;
  wait?: number;
  constructor(code: string, wait?: number) { super(code); this.code = code; this.wait = wait; }
}

/** Sign-in by text code needs the API in server/ (Beem SMS). Without it the phone option is hidden. */
export const PHONE_SIGNIN = MODE === 'firestore' && !!API_URL;

async function api<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL.replace(/\/$/, '') + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new OtpError('network'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new OtpError(data.error ?? 'server', data.wait);
  return data as T;
}

interface AuthState {
  user: User | null;
  ready: boolean;
  signInEmail(email: string, password: string): Promise<void>;
  signUp(name: string, email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  resendVerification(): Promise<void>;
  /** Texts a sign-in code; resolves with the number in +255 form. */
  sendPhoneCode(phone: string): Promise<string>;
  /** Checks the code and signs in; resolves true for a number that had no account until now. */
  verifyPhoneCode(phone: string, code: string): Promise<boolean>;
  setName(name: string): Promise<void>;
  signInDemo(): void;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const DEMO_KEY = 'epp-demo-session';

function toUser(u: FbUser): User {
  const email = (u.email ?? '').toLowerCase();
  const phone = u.phoneNumber ?? '';
  return {
    uid: u.uid,
    email,
    name: u.displayName || email || phone,
    emailVerified: u.emailVerified,
    phone,
    verified: u.emailVerified || !!phone,
    // Must match the list in firestore.rules; the rules are what actually enforce it.
    superAdmin: u.emailVerified && isSuperAdminEmail(email),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (MODE === 'demo' || !auth) {
      try { if (localStorage.getItem(DEMO_KEY)) setUser({ ...DEMO_USER }); } catch { /* ignore */ }
      setReady(true);
      return;
    }
    return onAuthStateChanged(auth, async (u) => {
      if (!u) { setUser(null); setReady(true); return; }
      const next = toUser(u);
      setUser(next);
      setReady(true);
      // Join any events this email was invited to.
      if (next.emailVerified && next.email) store.claimInvites?.(next.uid, next.email).catch(() => undefined);
    });
  }, []);

  const value: AuthState = {
    user,
    ready,
    async signInEmail(email, password) {
      if (!auth) return;
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    async signUp(name, email, password) {
      if (!auth) return;
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await sendEmailVerification(cred.user, { url: location.origin + '/login' });
      setUser(toUser(cred.user));
    },
    async resetPassword(email) {
      if (!auth) return;
      await sendPasswordResetEmail(auth, email.trim(), { url: location.origin + '/login' });
    },
    async resendVerification() {
      if (auth?.currentUser) await sendEmailVerification(auth.currentUser, { url: location.origin + '/login' });
    },
    async sendPhoneCode(phone) {
      const r = await api<{ phone: string }>('/auth/otp/send', { phone });
      return r.phone;
    },
    async verifyPhoneCode(phone, code) {
      if (!auth) return false;
      const r = await api<{ customToken: string; isNew: boolean }>('/auth/otp/verify', { phone, code });
      await signInWithCustomToken(auth, r.customToken);
      return r.isNew;
    },
    async setName(name) {
      const u = auth?.currentUser;
      if (!u || !name.trim()) return;
      await updateProfile(u, { displayName: name.trim() });
      setUser(toUser(u));
    },
    signInDemo() {
      try { localStorage.setItem(DEMO_KEY, '1'); } catch { /* ignore */ }
      setUser({ ...DEMO_USER });
    },
    async logout() {
      try { localStorage.removeItem(DEMO_KEY); } catch { /* ignore */ }
      if (auth) await signOut(auth);
      setUser(null);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
