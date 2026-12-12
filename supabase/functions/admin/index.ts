// Edge Function "admin": super admin integration keys. Deployed with verify_jwt = false because it
// checks the caller itself (and must answer CORS preflights). See _shared/admin.ts.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { adminHandler } from '../_shared/admin.ts';
import { masterKey } from '../_shared/crypto.ts';
import { origins } from '../_shared/http.ts';
import { errorLogFor } from '../_shared/errors.ts';
import { storeFor } from '../_shared/integrations.ts';
import { mgmtFor, projectRef } from '../_shared/mgmt.ts';
import { smsRouter } from '../_shared/smsRouter.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(adminHandler({
  store: storeFor(admin),
  key: () => masterKey(Deno.env.get('MASTER_KEY')),
  async userFor(token) {
    const { data, error } = await admin.auth.getUser(token);
    return error ? null : data.user;
  },
  origins: origins(Deno.env.get('ALLOWED_ORIGINS')),
  logError: errorLogFor(admin),
  sms: () => smsRouter({ store: storeFor(admin), key: masterKey(Deno.env.get('MASTER_KEY')) }),
  mgmt: mgmtFor(Deno.env.get('PLEDGES_MANAGEMENT_TOKEN'), projectRef(Deno.env.get('SUPABASE_URL')!)),
}));
