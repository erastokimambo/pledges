// What the functions need from the database. index.ts files back this with supabase-js (service role);
// tests back it with plain objects.
import { decrypt, type Box } from './crypto.ts';
import type { Settings } from './providers.ts';

export interface Store {
  /** Encrypted fields saved for a provider ({} when none). */
  integration(provider: string): Promise<Record<string, Box>>;
  saveIntegration(provider: string, fields: Record<string, Box>, by: string): Promise<void>;
  allIntegrations(): Promise<Record<string, Record<string, Box>>>;
  totpSecret(userId: string): Promise<string | null>;
  /** First-time authenticator setup. Must not replace an existing secret (resolves false then). */
  addTotpSecret?(userId: string, secret: string): Promise<boolean>;
  audit(actorId: string, action: string, target: string): Promise<void>;
}

export async function settingsFor(store: Pick<Store, 'integration'>, key: Uint8Array, provider: string): Promise<Settings> {
  const fields = await store.integration(provider);
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decrypt(key, v)]));
}

/** Platform super admins by confirmed email. Keep in step with private.is_super_admin() in supabase/migrations. */
export const SUPER_ADMIN_EMAILS = ['kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com'];

export type AuthUser = { id: string; email?: string | null; email_confirmed_at?: string | null };
export const isSuperAdmin = (u: AuthUser | null) =>
  !!u?.email_confirmed_at && SUPER_ADMIN_EMAILS.includes(String(u.email ?? '').toLowerCase());
