// What the functions need from the database. index.ts files back this with supabase-js (service role);
// tests back it with plain objects.
import { decrypt, type Box } from './crypto.ts';
import type { Settings } from './providers.ts';

export interface Store {
  /** Encrypted fields saved for a provider ({} when none). */
  integration(provider: string): Promise<Record<string, Box>>;
  /** by null = the system (send job, sign-in hook). */
  saveIntegration(provider: string, fields: Record<string, Box>, by: string | null): Promise<void>;
  allIntegrations(): Promise<Record<string, Record<string, Box>>>;
  totpSecret(userId: string): Promise<string | null>;
  /** First-time authenticator setup. Must not replace an existing secret (resolves false then). */
  addTotpSecret?(userId: string, secret: string): Promise<boolean>;
  /** actorId null = done by the system (automatic gateway switch). */
  audit(actorId: string | null, action: string, target: string): Promise<void>;
  /** Roles from public.platform_roles ([] when none). */
  platformRoles?(userId: string): Promise<string[]>;
  /** Replace a user's platform roles ([] removes the row). */
  setPlatformRoles?(userId: string, roles: string[], by: string): Promise<void>;
  /** The account behind an id, or null. */
  userById?(userId: string): Promise<AuthUser | null>;
  /** public.invite_staff(): roles now if a confirmed account has the phone, else an open invite. */
  inviteStaff?(phone: string, name: string, roles: string[], by: string): Promise<{ status: 'granted' | 'invited'; userId: string | null; inviteId: string | null }>;
  /** Removes an open (not yet accepted) invite; false when there is none with that id. */
  cancelInvite?(id: string): Promise<boolean>;
}

export async function settingsFor(store: Pick<Store, 'integration'>, key: Uint8Array, provider: string): Promise<Settings> {
  const fields = await store.integration(provider);
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decrypt(key, v)]));
}

/** The SMS gateway in use (first in the priority order kept in integrations row "sms_gateway"). Beem by default. */
export async function smsGateway(store: Pick<Store, 'integration'>, key: Uint8Array): Promise<'beem' | 'nextsms'> {
  const use = (await settingsFor(store, key, 'sms_gateway')).use;
  return use === 'nextsms' ? 'nextsms' : 'beem';
}

/** Keys for a channel. "sms" gives the in-use gateway's keys plus gateway (sending itself goes through smsRouter). */
export async function channelSettings(store: Pick<Store, 'integration'>, key: Uint8Array, channel: string): Promise<Settings> {
  if (channel !== 'sms') return settingsFor(store, key, channel);
  const gateway = await smsGateway(store, key);
  return { ...(await settingsFor(store, key, gateway === 'nextsms' ? 'nextsms' : 'sms')), gateway };
}

/** Platform super admins by confirmed email. Keep in step with private.is_super_admin() in supabase/migrations. */
export const SUPER_ADMIN_EMAILS = ['kimambo.erasto@gmail.com', 'mifumoupdates@gmail.com'];

export type AuthUser = { id: string; email?: string | null; email_confirmed_at?: string | null; phone_confirmed_at?: string | null };
/** An owner: always super admin, whatever public.platform_roles says (private.is_owner()). */
export const isSuperAdmin = (u: AuthUser | null) =>
  !!u?.email_confirmed_at && SUPER_ADMIN_EMAILS.includes(String(u.email ?? '').toLowerCase());
export const isOwner = isSuperAdmin;

export const PLATFORM_ROLES = ['super_admin', 'support', 'finance'] as const;

/** Owner, or a confirmed account holding the super_admin role (same rule as private.is_super_admin()). */
export async function isSuperAdminNow(store: Pick<Store, 'platformRoles'>, u: AuthUser | null): Promise<boolean> {
  if (!u) return false;
  if (isOwner(u)) return true;
  if (!u.email_confirmed_at && !u.phone_confirmed_at) return false;
  return ((await store.platformRoles?.(u.id)) ?? []).includes('super_admin');
}
