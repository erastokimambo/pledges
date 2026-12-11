// Edge Function "send-sms": Supabase Auth's Send SMS hook. Texts sign-in codes through Beem.
// Set as the hook in Auth → Hooks; its secret goes in SEND_SMS_HOOK_SECRETS ("v1,whsec_…").
import { createClient } from 'npm:@supabase/supabase-js@2';
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { getIntegration } from '../_shared/integrations.ts';
import { sms } from '../_shared/providers.ts';
import { smsHookHandler } from '../_shared/smsHook.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const hook = new Webhook((Deno.env.get('SEND_SMS_HOOK_SECRETS') ?? '').replace(/^v1,whsec_/, ''));

Deno.serve(smsHookHandler({
  verify: (payload, headers) => hook.verify(payload, headers),
  settings: () => getIntegration(admin, 'sms'),
  send: sms,
  host: Deno.env.get('SITE_HOST') ?? 'pledges-8xs.pages.dev',
}));
