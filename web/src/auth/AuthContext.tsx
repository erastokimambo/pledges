import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { MODE, store, API_URL } from '../data';
import { DEMO_USER } from '../data/seed';
import { backend, AuthFailure, OtpError, PasskeyError, type User, type Passkey, type PasskeyApi } from './backends';

export type { User, Passkey };
export { OtpError, AuthFailure, PasskeyError };

/** Passkey sign-in and management, or null where passkeys can't work (demo, Firebase, Android app, old browser). */
export const passkeys: PasskeyApi | null = backend?.passkeys ?? null;
/** A fresh 6-digit code before deleting an account or event, or null where the backend has none (demo). */
export const confirmCode = backend?.confirmCode ?? null;

/**
 * Sign-in by text code. On Supabase it is built in (codes go out through Beem via the Send SMS hook).
 * On Firebase it needs the API in server/. Without either the phone option is hidden.
 */
export const PHONE_SIGNIN = MODE === 'supabase' || (MODE === 'firestore' && !!API_URL);

/** Access token for our own API (admin keys), or '' when signed out. */
export const idToken = () => backend?.idToken() ?? Promise.resolve('');

interface AuthState {
  user: User | null;
  ready: boolean;
  signInEmail(email: string, password: string): Promise<void>;
  signUp(first: string, last: string, email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  resendVerification(): Promise<void>;
  /** Texts a sign-in code; resolves with the number in +255 form. */
  sendPhoneCode(phone: string): Promise<string>;
  /** Checks the code and signs in; resolves true for a number that had no account until now. */
  verifyPhoneCode(phone: string, code: string): Promise<boolean>;
  /** First and last name; a single full name is split at the first space. */
  setName(first: string, last?: string): Promise<void>;
  /** Adds an email; a confirmation link goes to it and nothing waits on it. */
  setEmail(email: string): Promise<void>;
  signInDemo(): void;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const DEMO_KEY = 'epp-demo-session';
// Supabase gives no session until the email is confirmed; this keeps the "check your email" page up meanwhile.
const PENDING_KEY = 'epp-pending-verification';

function pendingUser(): User | null {
  try { const raw = sessionStorage.getItem(PENDING_KEY); return raw ? (JSON.parse(raw) as User) : null; } catch { return null; }
}
function setPending(u: User | null) {
  try { if (u) sessionStorage.setItem(PENDING_KEY, JSON.stringify(u)); else sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (MODE === 'demo' || !backend) {
      // VITE_SKIP_LOGIN=1 in web/.env.local opens straight into the demo data when running `npm run dev`.
      // Only in demo mode and dev builds, so it can never skip sign-in on the real site.
      const skip = import.meta.env.DEV && import.meta.env.VITE_SKIP_LOGIN === '1';
      try { if (skip || localStorage.getItem(DEMO_KEY)) setUser({ ...DEMO_USER }); } catch { /* ignore */ }
      setReady(true);
      return;
    }
    // Local only: VITE_DEV_EMAIL + VITE_DEV_PASSWORD in web/.env.local sign this account in by itself,
    // so `npm run dev` runs on the real backend without the sign-in screen. Never in a built site.
    const devEmail = import.meta.env.DEV ? (import.meta.env.VITE_DEV_EMAIL as string | undefined) : undefined;
    const devPassword = import.meta.env.DEV ? (import.meta.env.VITE_DEV_PASSWORD as string | undefined) : undefined;
    let triedDev = false;
    return backend.watch((u) => {
      if (!u && devEmail && devPassword && !triedDev) {
        triedDev = true;
        // Hold the loading screen until it's done, so the link you opened stays open.
        backend!.signInEmail(devEmail, devPassword).catch((e) => {
          console.warn('Dev sign-in failed, showing the sign-in screen:', e);
          setUser(pendingUser()); setReady(true);
        });
        return;
      }
      if (u) setPending(null);
      setUser(u ?? pendingUser());
      setReady(true);
      // Join any events this email or phone was invited to.
      if (u?.verified) store.claimInvites?.(u.uid, u.emailVerified ? u.email : '').catch(() => undefined);
    });
  }, []);

  const value: AuthState = {
    user,
    ready,
    async signInEmail(email, password) {
      if (!backend) return;
      try {
        await backend.signInEmail(email, password);
      } catch (e) {
        // Supabase refuses sign-in until the email is confirmed: show the "check your email" page instead.
        if (e instanceof AuthFailure && e.code === 'auth/email-not-confirmed') {
          const u: User = { uid: '', email: email.trim().toLowerCase(), name: email.trim(), emailVerified: false, phone: '', verified: false, superAdmin: false };
          setPending(u); setUser(u);
          return;
        }
        throw e;
      }
    },
    async signUp(first, last, email, password) {
      if (!backend) return;
      const u = await backend.signUp(first, last, email, password);
      if (u && !u.emailVerified) setPending(u);
      if (u) setUser(u);
    },
    async resetPassword(email) {
      await backend?.resetPassword(email);
    },
    async resendVerification() {
      if (user?.email) await backend?.resendVerification(user.email);
    },
    async sendPhoneCode(phone) {
      if (!backend) throw new OtpError('server');
      return backend.sendPhoneCode(phone);
    },
    async verifyPhoneCode(phone, code) {
      if (!backend) return false;
      return backend.verifyPhoneCode(phone, code);
    },
    async setName(first, last) {
      const u = await backend?.setName(first, last);
      if (u) setUser(u);
    },
    async setEmail(email) {
      await backend?.setEmail(email);
    },
    signInDemo() {
      try { localStorage.setItem(DEMO_KEY, '1'); } catch { /* ignore */ }
      setUser({ ...DEMO_USER });
    },
    async logout() {
      try { localStorage.removeItem(DEMO_KEY); } catch { /* ignore */ }
      setPending(null);
      await backend?.logout();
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
