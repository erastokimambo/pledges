import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth, MODE } from '../data';
import { DEMO_USER } from '../data/seed';

export interface User {
  uid: string;
  email: string;
  name: string;
  superAdmin: boolean;
}

interface AuthState {
  user: User | null;
  ready: boolean;
  signInEmail(email: string, password: string): Promise<void>;
  signInGoogle(): Promise<void>;
  signInDemo(): void;
  logout(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const DEMO_KEY = 'epp-demo-session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (MODE === 'demo' || !auth) {
      try { if (localStorage.getItem(DEMO_KEY)) setUser(DEMO_USER); } catch { /* ignore */ }
      setReady(true);
      return;
    }
    return onAuthStateChanged(auth, async (u) => {
      if (!u) { setUser(null); setReady(true); return; }
      const token = await u.getIdTokenResult();
      setUser({ uid: u.uid, email: u.email ?? '', name: u.displayName ?? u.email ?? '', superAdmin: token.claims.superAdmin === true });
      setReady(true);
    });
  }, []);

  const value: AuthState = {
    user,
    ready,
    async signInEmail(email, password) {
      if (!auth) return;
      await signInWithEmailAndPassword(auth, email, password);
    },
    async signInGoogle() {
      if (!auth) return;
      await signInWithPopup(auth, new GoogleAuthProvider());
    },
    signInDemo() {
      try { localStorage.setItem(DEMO_KEY, '1'); } catch { /* ignore */ }
      setUser(DEMO_USER);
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
