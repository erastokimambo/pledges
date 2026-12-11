// Small key-value store for OAuth state (registered clients, pending sign-ins, codes, refresh tokens)
// and, in hosted mode, each person's Supabase session.
// Hosted: table public.mcp_oauth, which only the service role can reach (supabase/migrations).

import type { SupabaseClient } from '@supabase/supabase-js';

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
      return structuredClone(e.value) as T;
    },
    async set(kind, id, value, ttlMs) { m.set(`${kind}/${id}`, { value: structuredClone(value), expiresAt: ttlMs ? now() + ttlMs : undefined }); },
    async del(kind, id) { m.delete(`${kind}/${id}`); },
  };
}

/** Postgres-backed store. `admin` must use the service role key. Expired rows are ignored (and purged by the migration's cron job when pg_cron is on). */
export function supabaseKv(admin: SupabaseClient, table = 'mcp_oauth'): Kv {
  const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
  return {
    async get<T>(kind: string, id: string) {
      const { data, error } = await admin.from(table).select('value, expires_at').eq('kind', kind).eq('id', id).maybeSingle();
      fail(error);
      if (!data) return null;
      if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) return null;
      return data.value as T;
    },
    async set(kind, id, value, ttlMs) {
      const { error } = await admin.from(table).upsert({ kind, id, value, expires_at: ttlMs ? new Date(Date.now() + ttlMs).toISOString() : null });
      fail(error);
    },
    async del(kind, id) {
      const { error } = await admin.from(table).delete().eq('kind', kind).eq('id', id);
      fail(error);
    },
  };
}

/** A person's Supabase session kept in the Kv, so a hosted session survives restarts and refreshes its tokens. */
export function sessionStorageFor(kv: Kv, uid: string, ttlMs = 30 * 24 * 60 * 60 * 1000) {
  return {
    getItem: async (_key: string) => kv.get<string>('sbsession', uid),
    setItem: async (_key: string, value: string) => kv.set('sbsession', uid, value, ttlMs),
    removeItem: async (_key: string) => kv.del('sbsession', uid),
  };
}
