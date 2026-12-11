// Small key-value store for OAuth state (registered clients, pending sign-ins, codes, refresh tokens).
// Hosted: Firestore via firebase-admin, in a collection the rules deny to every client.

export interface Kv {
  get<T>(kind: string, id: string): Promise<T | null>;
  set<T>(kind: string, id: string, value: T, ttlMs?: number): Promise<void>;
  del(kind: string, id: string): Promise<void>;
}

type Entry = { value: unknown; expiresAt?: number };

export function memoryKv(now = () => Date.now()): Kv {
  const m = new Map<string, Entry>();
  return {
    async get<T>(kind: string, id: string) {
      const e = m.get(`${kind}/${id}`);
      if (!e) return null;
      if (e.expiresAt && e.expiresAt < now()) { m.delete(`${kind}/${id}`); return null; }
      return e.value as T;
    },
    async set(kind, id, value, ttlMs) { m.set(`${kind}/${id}`, { value, expiresAt: ttlMs ? now() + ttlMs : undefined }); },
    async del(kind, id) { m.delete(`${kind}/${id}`); },
  };
}

/** Firestore-backed store. `db` is a firebase-admin Firestore. Turn on a TTL policy on `expiresAt` to clean up. */
export function firestoreKv(db: import('firebase-admin/firestore').Firestore, collection = 'mcpOAuth'): Kv {
  const ref = (kind: string, id: string) => db.collection(collection).doc(`${kind}_${id}`);
  return {
    async get<T>(kind: string, id: string) {
      const s = await ref(kind, id).get();
      if (!s.exists) return null;
      const { value, expiresAt } = s.data() as { value: T; expiresAt?: Date | { toDate(): Date } };
      const exp = expiresAt && ('toDate' in expiresAt ? expiresAt.toDate() : expiresAt);
      if (exp && exp.getTime() < Date.now()) return null;
      return value;
    },
    async set(kind, id, value, ttlMs) {
      await ref(kind, id).set({ value, ...(ttlMs ? { expiresAt: new Date(Date.now() + ttlMs) } : {}) });
    },
    async del(kind, id) { await ref(kind, id).delete(); },
  };
}
