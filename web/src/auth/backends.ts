// Sign-in for each backend behind one small interface, so AuthContext and the pages don't care
// whether accounts live in Firebase Auth (being retired) or Supabase Auth.

import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, updateProfile, signOut, signInWithCustomToken, getIdToken, type User as FbUser,
} from 'firebase/auth';
import type { SupabaseClient, User as SbUser } from '@supabase/supabase-js';
import { auth, supabase, API_URL } from '../data';
import { isSuperAdminEmail } from './admins';
import { normalizePhone } from '../domain/phone';
import { publicOrigin } from '../native/platform';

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

/** Email sign-in failure. `code` uses the Firebase names (auth/…) that Login.tsx maps to messages. */
export class AuthFailure extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

/** Thrown by the text-code calls; `code` is a key under auth.otpErrors in i18n. */
export class OtpError extends Error {
  code: string;
  wait?: number;
  constructor(code: string, wait?: number) { super(code); this.code = code; this.wait = wait; }
}

export interface AuthBackend {
  /** Calls back with the signed-in user (or null) now and on every change. */
  watch(cb: (u: User | null) => void): () => void;
  signInEmail(email: string, password: string): Promise<void>;
  /** Resolves with the new, not yet confirmed user to show the "check your email" page. */
  signUp(name: string, email: string, password: string): Promise<User | null>;
  resetPassword(email: string): Promise<void>;
  resendVerification(email: string): Promise<void>;
  sendPhoneCode(phone: string): Promise<string>;
  verifyPhoneCode(phone: string, code: string): Promise<boolean>;
  setName(name: string): Promise<User | null>;
  logout(): Promise<void>;
  /** Access token for calls to our own API (admin keys). */
  idToken(): Promise<string>;
}

// Email links must open the website, also when sent from the Android app (origin https://localhost there).
const redirect = () => publicOrigin() + '/login';

// ------------------------------------------------------------------ Supabase

function fromSupabase(u: SbUser): User {
  const email = (u.email ?? '').toLowerCase();
  const phone = u.phone ? '+' + u.phone.replace(/^\+/, '') : '';
  const emailVerified = !!u.email_confirmed_at;
  const phoneVerified = !!u.phone && !!u.phone_confirmed_at;
  const name = String(u.user_metadata?.name ?? '').trim();
  return {
    uid: u.id,
    email,
    name: name || email || phone,
    emailVerified,
    phone,
    verified: emailVerified || phoneVerified,
    // The database (private.is_super_admin) is what actually enforces this.
    superAdmin: emailVerified && isSuperAdminEmail(email),
  };
}

/** Supabase error code -> the Firebase-style code Login.tsx understands. */
export function emailCode(e: { code?: string; status?: number; name?: string } | null | undefined): string {
  const c = e?.code ?? '';
  if (c === 'invalid_credentials' || c === 'user_not_found') return 'auth/invalid-credential';
  if (c === 'user_already_exists' || c === 'email_exists') return 'auth/email-already-in-use';
  if (c === 'weak_password') return 'auth/weak-password';
  if (c === 'email_address_invalid' || c === 'validation_failed') return 'auth/invalid-email';
  if (c.startsWith('over_') || e?.status === 429) return 'auth/too-many-requests';
  if (c === 'email_not_confirmed') return 'auth/email-not-confirmed';
  return 'auth/other';
}

/** Supabase error code -> key under auth.otpErrors. */
export function otpCode(e: { code?: string; status?: number; name?: string } | null | undefined): string {
  const c = e?.code ?? '';
  if (e?.name === 'AuthRetryableFetchError') return 'network';
  if (c === 'over_sms_send_rate_limit') return 'wait';
  if (c === 'sms_send_failed' || c === 'hook_timeout' || c.startsWith('hook_')) return 'send_failed';
  if (c === 'otp_expired' || c === 'invalid_credentials') return 'wrong_code';
  if (c === 'validation_failed') return 'bad_phone';
  if (c.startsWith('over_') || e?.status === 429) return 'too_many_requests';
  return 'server';
}

export function supabaseBackend(sb: SupabaseClient): AuthBackend {
  return {
    watch(cb) {
      void sb.auth.getSession().then(({ data }) => cb(data.session ? fromSupabase(data.session.user) : null));
      const { data } = sb.auth.onAuthStateChange((_ev, session) => {
        // Run outside the auth callback: Supabase warns against awaiting its own calls inside it.
        setTimeout(() => cb(session ? fromSupabase(session.user) : null), 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signInEmail(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new AuthFailure(emailCode(error));
    },
    async signUp(name, email, password) {
      const { data, error } = await sb.auth.signUp({
        email: email.trim(), password,
        options: { data: { name: name.trim() }, emailRedirectTo: redirect() },
      });
      if (error) throw new AuthFailure(emailCode(error));
      return data.user ? fromSupabase(data.user) : null;
    },
    async resetPassword(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect() });
      if (error) throw new AuthFailure(emailCode(error));
    },
    async resendVerification(email) {
      const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirect() } });
      if (error) throw new AuthFailure(emailCode(error));
    },
    async sendPhoneCode(input) {
      const phone = normalizePhone(input);
      if (!phone) throw new OtpError('bad_phone');
      const { error } = await sb.auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
      if (error) {
        const code = otpCode(error);
        throw new OtpError(code, code === 'wait' ? 60 : undefined);
      }
      return phone;
    },
    async verifyPhoneCode(phone, code) {
      if (!/^\d{6}$/.test(code)) throw new OtpError('bad_code');
      const { data, error } = await sb.auth.verifyOtp({ phone, token: code, type: 'sms' });
      if (error || !data.user) throw new OtpError(otpCode(error));
      // A number with no name yet is a new account: Login asks for the name next.
      return !String(data.user.user_metadata?.name ?? '').trim();
    },
    async setName(name) {
      if (!name.trim()) return null;
      const { data, error } = await sb.auth.updateUser({ data: { name: name.trim() } });
      if (error) throw error;
      return data.user ? fromSupabase(data.user) : null;
    },
    async logout() {
      await sb.auth.signOut();
    },
    async idToken() {
      const { data } = await sb.auth.getSession();
      return data.session?.access_token ?? '';
    },
  };
}

// ------------------------------------------------------------------ Firebase (being retired)

function fromFirebase(u: FbUser): User {
  const email = (u.email ?? '').toLowerCase();
  const phone = u.phoneNumber ?? '';
  return {
    uid: u.uid,
    email,
    name: u.displayName || email || phone,
    emailVerified: u.emailVerified,
    phone,
    verified: u.emailVerified || !!phone,
    superAdmin: u.emailVerified && isSuperAdminEmail(email),
  };
}

async function api<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL.replace(/\/$/, '') + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new OtpError('network'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new OtpError(data.error ?? 'server', data.wait);
  return data as T;
}

const fbCode = (e: unknown) => new AuthFailure((e as { code?: string })?.code ?? 'auth/other');

export function firebaseBackend(a: NonNullable<typeof auth>): AuthBackend {
  return {
    watch(cb) {
      return onAuthStateChanged(a, (u) => cb(u ? fromFirebase(u) : null));
    },
    async signInEmail(email, password) {
      try { await signInWithEmailAndPassword(a, email.trim(), password); } catch (e) { throw fbCode(e); }
    },
    async signUp(name, email, password) {
      try {
        const cred = await createUserWithEmailAndPassword(a, email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await sendEmailVerification(cred.user, { url: redirect() });
        return fromFirebase(cred.user);
      } catch (e) { throw fbCode(e); }
    },
    async resetPassword(email) {
      try { await sendPasswordResetEmail(a, email.trim(), { url: redirect() }); } catch (e) { throw fbCode(e); }
    },
    async resendVerification() {
      if (a.currentUser) await sendEmailVerification(a.currentUser, { url: redirect() });
    },
    async sendPhoneCode(phone) {
      const r = await api<{ phone: string }>('/auth/otp/send', { phone });
      return r.phone;
    },
    async verifyPhoneCode(phone, code) {
      const r = await api<{ customToken: string; isNew: boolean }>('/auth/otp/verify', { phone, code });
      await signInWithCustomToken(a, r.customToken);
      return r.isNew;
    },
    async setName(name) {
      const u = a.currentUser;
      if (!u || !name.trim()) return null;
      await updateProfile(u, { displayName: name.trim() });
      return fromFirebase(u);
    },
    async logout() {
      await signOut(a);
    },
    async idToken() {
      return a.currentUser ? getIdToken(a.currentUser) : '';
    },
  };
}

/** The backend for this build, or null in demo mode. */
export const backend: AuthBackend | null = supabase ? supabaseBackend(supabase) : auth ? firebaseBackend(auth) : null;
