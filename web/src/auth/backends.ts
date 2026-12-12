// Sign-in for each backend behind one small interface, so AuthContext and the pages don't care
// whether accounts live in Firebase Auth (being retired) or Supabase Auth.

import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, updateProfile, verifyBeforeUpdateEmail, signOut, signInWithCustomToken, getIdToken, type User as FbUser,
} from 'firebase/auth';
import type { SupabaseClient, User as SbUser } from '@supabase/supabase-js';
import { auth, supabase, API_URL } from '../data';
import { isSuperAdminEmail } from './admins';
import { normalizePhone } from '../domain/phone';
import { nameFields, splitName } from '../domain/names';
import { emailCode, otpCode, passkeyCode, deviceName } from './errors';

export { emailCode, otpCode };
import { publicOrigin, isNative } from '../native/platform';

export interface User {
  uid: string;
  email: string;
  /** Full name, shown everywhere. Falls back to the email or number until one is given. */
  name: string;
  firstName?: string;
  lastName?: string;
  /** False until the person has given a name (a new account by mobile number). */
  named?: boolean;
  emailVerified: boolean;
  /** +255… when the account signs in by text code. */
  phone: string;
  /** A verified email or a phone number proved by a texted code. */
  verified: boolean;
  superAdmin: boolean;
  /** Platform roles from public.platform_roles (super_admin, support, finance); owners get owner + super_admin. */
  platformRoles?: string[];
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

/** Thrown by the passkey calls; `code` is a key under passkeys.errors in i18n. */
export class PasskeyError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string;
}

/** Passkeys (Face ID, fingerprint, screen lock): Supabase only, in a browser that has WebAuthn. */
export interface PasskeyApi {
  signIn(): Promise<void>;
  add(): Promise<void>;
  list(): Promise<Passkey[]>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface AuthBackend {
  /** Calls back with the signed-in user (or null) now and on every change. */
  watch(cb: (u: User | null) => void): () => void;
  signInEmail(email: string, password: string): Promise<void>;
  /** Resolves with the new, not yet confirmed user to show the "check your email" page. */
  signUp(first: string, last: string, email: string, password: string): Promise<User | null>;
  resetPassword(email: string): Promise<void>;
  resendVerification(email: string): Promise<void>;
  sendPhoneCode(phone: string): Promise<string>;
  verifyPhoneCode(phone: string, code: string): Promise<boolean>;
  /** Saves first and last name; a single full name is split at the first space. */
  setName(first: string, last?: string): Promise<User | null>;
  /** Adds an email to an account; a link is sent to confirm it, the account works meanwhile. */
  setEmail(email: string): Promise<void>;
  logout(): Promise<void>;
  /** Access token for calls to our own API (admin keys). */
  idToken(): Promise<string>;
  /** Missing where passkeys can't work (Firebase, the Android app, old browsers). */
  passkeys?: PasskeyApi;
  /** "Confirm it's you" with a fresh 6-digit code (deleting an account or an event). Supabase only. */
  confirmCode?: ConfirmCodeApi;
}

export interface ConfirmCodeApi {
  /** Texts the code to the account's phone, or emails it when there is no confirmed phone. */
  send(): Promise<{ via: 'sms' | 'email'; to: string }>;
  /** Checks the code; the session then counts as just confirmed for ten minutes. */
  verify(code: string): Promise<void>;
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
  const split = splitName(name);
  return {
    uid: u.id,
    email,
    name: name || email || phone,
    firstName: String(u.user_metadata?.first_name ?? '').trim() || split.first,
    lastName: String(u.user_metadata?.last_name ?? '').trim() || split.last,
    named: !!name,
    emailVerified,
    phone,
    verified: emailVerified || phoneVerified,
    // The database (private.is_super_admin) is what actually enforces this.
    superAdmin: emailVerified && isSuperAdminEmail(email),
  };
}

// The Android app runs from https://localhost, which can't own a passkey for the website's domain.
const webAuthnReady = () => !isNative && typeof window !== 'undefined' && !!window.PublicKeyCredential && window.isSecureContext;

const pk = (e: unknown) => new PasskeyError(passkeyCode(e as Parameters<typeof passkeyCode>[0]));

function supabasePasskeys(sb: SupabaseClient): PasskeyApi {
  return {
    async signIn() {
      let res;
      try { res = await sb.auth.signInWithPasskey(); } catch (e) { throw pk(e); }
      if (res.error) throw pk(res.error);
    },
    async add() {
      let res;
      try { res = await sb.auth.registerPasskey(); } catch (e) { throw pk(e); }
      if (res.error) throw pk(res.error);
      // Name it after this device when the passkey provider gave no name, so the list tells them apart.
      const name = deviceName(navigator.userAgent);
      if (res.data && !res.data.friendly_name && name) {
        await sb.auth.passkey.update({ passkeyId: res.data.id, friendlyName: name }).catch(() => undefined);
      }
    },
    async list() {
      const { data, error } = await sb.auth.passkey.list();
      if (error) throw pk(error);
      return (data ?? []).map((p) => ({ id: p.id, name: p.friendly_name ?? '', createdAt: p.created_at, lastUsedAt: p.last_used_at ?? '' }));
    },
    async rename(id, name) {
      const { error } = await sb.auth.passkey.update({ passkeyId: id, friendlyName: name.trim().slice(0, 120) });
      if (error) throw pk(error);
    },
    async remove(id) {
      const { error } = await sb.auth.passkey.delete({ passkeyId: id });
      if (error) throw pk(error);
    },
  };
}

/** Re-confirms the signed-in person with a one-time code (Supabase records it in the session's amr claim). */
function supabaseConfirmCode(sb: SupabaseClient): ConfirmCodeApi {
  let target: { phone: string } | { email: string } | null = null;
  return {
    async send() {
      const { data } = await sb.auth.getUser();
      const u = data.user;
      if (!u) throw new OtpError('server');
      const phone = u.phone && u.phone_confirmed_at ? '+' + u.phone.replace(/^\+/, '') : '';
      const email = u.email && u.email_confirmed_at ? u.email : '';
      if (!phone && !email) throw new OtpError('server');
      target = phone ? { phone } : { email };
      const { error } = await sb.auth.signInWithOtp({ ...target, options: { shouldCreateUser: false } });
      if (error) {
        const code = otpCode(error);
        throw new OtpError(code, code === 'wait' ? 60 : undefined);
      }
      return phone ? { via: 'sms', to: phone } : { via: 'email', to: email };
    },
    async verify(code) {
      if (!target) throw new OtpError('expired');
      if (!/^\d{6}$/.test(code)) throw new OtpError('bad_code');
      const res = 'phone' in target
        ? await sb.auth.verifyOtp({ phone: target.phone, token: code, type: 'sms' })
        : await sb.auth.verifyOtp({ email: target.email, token: code, type: 'email' });
      if (res.error || !res.data.user) throw new OtpError(otpCode(res.error));
    },
  };
}

export function supabaseBackend(sb: SupabaseClient): AuthBackend {
  return {
    passkeys: webAuthnReady() ? supabasePasskeys(sb) : undefined,
    confirmCode: supabaseConfirmCode(sb),
    watch(cb) {
      // Platform roles come from the database (Super admin → Users), so a role given there shows the admin area.
      const withRoles = async (u: SbUser | undefined | null) => {
        if (!u) return null;
        const base = fromSupabase(u);
        if (!base.verified) return base;
        const { data, error } = await sb.rpc('my_platform_roles');
        const roles = !error && Array.isArray(data) ? (data as string[]) : [];
        return { ...base, platformRoles: roles, superAdmin: base.superAdmin || roles.includes('super_admin') };
      };
      void sb.auth.getSession().then(async ({ data }) => cb(await withRoles(data.session?.user)));
      const { data } = sb.auth.onAuthStateChange((_ev, session) => {
        // Run outside the auth callback: Supabase warns against awaiting its own calls inside it.
        setTimeout(() => { void withRoles(session?.user).then(cb); }, 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signInEmail(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new AuthFailure(emailCode(error));
    },
    async signUp(first, last, email, password) {
      const { data, error } = await sb.auth.signUp({
        email: email.trim(), password,
        options: { data: nameFields(first, last), emailRedirectTo: redirect() },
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
    async setName(first, last = '') {
      if (!first.trim()) return null;
      const { data, error } = await sb.auth.updateUser({ data: nameFields(first, last) });
      if (error) throw error;
      return data.user ? fromSupabase(data.user) : null;
    },
    async setEmail(email) {
      const { error } = await sb.auth.updateUser({ email: email.trim() }, { emailRedirectTo: redirect() });
      if (error) throw new AuthFailure(emailCode(error));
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
    firstName: splitName(u.displayName ?? '').first,
    lastName: splitName(u.displayName ?? '').last,
    named: !!u.displayName,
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
    async signUp(first, last, email, password) {
      try {
        const cred = await createUserWithEmailAndPassword(a, email.trim(), password);
        await updateProfile(cred.user, { displayName: nameFields(first, last).name });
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
    async setName(first, last = '') {
      const u = a.currentUser;
      if (!u || !first.trim()) return null;
      await updateProfile(u, { displayName: nameFields(first, last).name });
      return fromFirebase(u);
    },
    async setEmail(email) {
      const u = a.currentUser;
      if (!u) return;
      try { await verifyBeforeUpdateEmail(u, email.trim(), { url: redirect() }); } catch (e) { throw fbCode(e); }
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
