// Reading and writing the encrypted integration keys (table public.integrations, service role only).
// Other functions (send-messages, payments) read keys with getIntegration().
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { masterKey, type Box } from './crypto.ts';
import type { Settings } from './providers.ts';
import { channelSettings, type Store } from './store.ts';

export type Provider = string; // 'sms' | 'whatsapp' | 'payments'

/** Decrypted keys for one provider ({} when none saved). `admin` must use the service role key. */
// 'sms' is the SMS channel: it returns the keys of the gateway chosen on the admin page (Beem or NextSMS) plus `gateway`.
export function getIntegration(admin: SupabaseClient, provider: Provider, key = masterKey(Deno.env.get('MASTER_KEY'))): Promise<Settings> {
  return channelSettings(storeFor(admin), key, provider);
}

/** The database side of the admin functions, on a service-role client. */
export function storeFor(admin: SupabaseClient): Store {
  const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
  return {
    async integration(provider) {
      const { data, error } = await admin.from('integrations').select('fields').eq('provider', provider).maybeSingle();
      fail(error);
      return (data?.fields ?? {}) as Record<string, Box>;
    },
    async allIntegrations() {
      const { data, error } = await admin.from('integrations').select('provider, fields');
      fail(error);
      return Object.fromEntries((data ?? []).map((r: { provider: string; fields: Record<string, Box> }) => [r.provider, r.fields ?? {}]));
    },
    async saveIntegration(provider, fields, by) {
      const { error } = await admin.from('integrations').upsert({ provider, fields, updated_at: new Date().toISOString(), updated_by: by });
      fail(error);
    },
    async totpSecret(userId) {
      const { data, error } = await admin.from('admin_secrets').select('totp_secret').eq('user_id', userId).maybeSingle();
      fail(error);
      return data?.totp_secret ?? null;
    },
    async addTotpSecret(userId, secret) {
      const { error } = await admin.from('admin_secrets').insert({ user_id: userId, totp_secret: secret });
      if (error?.code === '23505') return false; // already set up
      fail(error);
      return true;
    },
    async platformRoles(userId) {
      const { data, error } = await admin.from('platform_roles').select('roles').eq('user_id', userId).maybeSingle();
      fail(error);
      return (data?.roles ?? []) as string[];
    },
    async setPlatformRoles(userId, roles, by) {
      if (!roles.length) {
        const { error } = await admin.from('platform_roles').delete().eq('user_id', userId);
        return fail(error);
      }
      const { error } = await admin.from('platform_roles')
        .upsert({ user_id: userId, roles, added_by: by, updated_at: new Date().toISOString() });
      fail(error);
    },
    async userById(userId) {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error) return null;
      return data.user ? { id: data.user.id, email: data.user.email, email_confirmed_at: data.user.email_confirmed_at, phone_confirmed_at: data.user.phone_confirmed_at } : null;
    },
    async audit(actorId, action, target) { // actorId null: the system did it
      const { error } = await admin.from('audit').insert({ id: crypto.randomUUID().replace(/-/g, '').slice(0, 20), event_id: '_platform', actor_id: actorId, action, target });
      fail(error);
    },
  };
}
