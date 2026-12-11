import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, updateProfile, signOut, type User as FbUser,
} from 'firebase/auth';
import { auth, MODE, store } from '../data';
import { DEMO_USER } from '../data/seed';
import { isSuperAdminEmail } from './admins';

export interface User {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  superAdmin: boolean;
}

interface AuthState {
  user: User | null;
  ready: boolean;
  signInEmail(email: string, password: string): Promise<void>;
  signUp(name: string, email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  resendVerification(): Promise<void>;
  signInDemo(): void;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const DEMO_KEY = 'epp-demo-session';

function toUser(u: FbUser): User {
  const email = (u.email ?? '').toLowerCase();
  return {
    uid: u.uid,
    email,
    name: u.displayName || email,
    emailVerified: u.emailVerified,
    // Must match the list in firestore.rules; the rules are what actually enforce it.
    superAdmin: u.emailVerified && isSuperAdminEmail(email),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (MODE === 'demo' || !auth) {
      try { if (localStorage.getItem(DEMO_KEY)) setUser({ ...DEMO_USER, emailVerified: true }); } catch { /* ignore */ }
      setReady(true);
      return;
    }
    return onAuthStateChanged(auth, async (u) => {
      if (!u) { setUser(null); setReady(true); return; }
      const next = toUser(u);
      setUser(next);
      setReady(true);
      // Join any events this email was invited to.
      if (next.emailVerified) store.claimInvites?.(next.uid, next.email).catch(() => undefined);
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
    signInDemo() {
      try { localStorage.setItem(DEMO_KEY, '1'); } catch { /* ignore */ }
      setUser({ ...DEMO_USER, emailVerified: true });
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
