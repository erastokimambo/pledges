// Edge Function "send-messages": sends queued SMS/WhatsApp messages. pg_cron calls it every minute
// (supabase/migrations/20261212020000_send_messages.sql) with the x-job-secret header, which must match
// the SEND_MESSAGES_SECRET function secret. Provider keys come from the Super admin page.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { getIntegration, storeFor } from '../_shared/integrations.ts';
import { masterKey } from '../_shared/crypto.ts';
import { smsRouter } from '../_shared/smsRouter.ts';
import { providers } from '../_shared/providers.ts';
import { runSendJob, sameSecret, SENDING_CHANNELS, type Claimed } from '../_shared/sendJob.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!sameSecret(req.headers.get('x-job-secret'), Deno.env.get('SEND_MESSAGES_SECRET'))) {
    return new Response('Forbidden', { status: 403 });
  }
  const result = await runSendJob({
    channels: SENDING_CHANNELS,
    providers,
    // SMS tries the gateways in priority order and fails over on a clear refusal (Super admin → Integration keys).
    sms: smsRouter({ store: storeFor(admin), key: masterKey(Deno.env.get('MASTER_KEY')) }),
    settingsFor: (ch) => getIntegration(admin, ch),
    async claim(channels, limit) {
      const { data, error } = await admin.rpc('claim_messages', { p_channels: channels, p_limit: limit });
      if (error) throw new Error(error.message);
      return (data ?? []) as Claimed[];
    },
    async finish(id, ok, err, via) {
      const { error } = await admin.rpc('finish_message', { p_id: id, p_ok: ok, p_error: err ?? null, p_provider_ref: via ?? null });
      if (error) throw new Error(error.message);
    },
  });
  console.log('send-messages', JSON.stringify(result));
  return Response.json(result);
});
