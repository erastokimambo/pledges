// Edge Function "send-sms": Supabase Auth's Send SMS hook. Texts sign-in codes through the SMS gateways in
// priority order, failing over on a clear refusal (smsRouter.ts).
// Set as the hook in Auth → Hooks; its secret goes in SEND_SMS_HOOK_SECRETS ("v1,whsec_…").
import { createClient } from 'npm:@supabase/supabase-js@2';
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { storeFor } from '../_shared/integrations.ts';
import { masterKey } from '../_shared/crypto.ts';
import { smsRouter } from '../_shared/smsRouter.ts';
import { smsHookHandler } from '../_shared/smsHook.ts';
import { errorLogFor } from '../_shared/errors.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const hook = new Webhook((Deno.env.get('SEND_SMS_HOOK_SECRETS') ?? '').replace(/^v1,whsec_/, ''));

Deno.serve(smsHookHandler({
  verify: (payload, headers) => hook.verify(payload, headers),
  // A new router per code, so it sees the latest order and gateway health.
  router: () => smsRouter({ store: storeFor(admin), key: masterKey(Deno.env.get('MASTER_KEY')) }),
  host: Deno.env.get('SITE_HOST') ?? 'pledges-8xs.pages.dev',
  logError: errorLogFor(admin),
}));
