// The bulk send job: takes queued messages from the database, sends them, records the outcome.
// Kept free of Supabase and Deno.serve so it can be tested with fakes (tests/functions.test.ts).
import { hasKeys, type Send, type Settings } from './providers.ts';

/** One claimed message, as public.claim_messages returns it. */
export interface Claimed {
  id: string;
  event_id: string;
  event_name: string;
  channel: string;
  kind: string;
  body: string;
  phone: string | null;
  opted_out: boolean;
  credits: number;
}

export interface JobDeps {
  /** public.claim_messages(channels, limit): marks up to `limit` queued messages as sending. */
  claim(channels: string[], limit: number): Promise<Claimed[]>;
  /** public.finish_message: sent, or failed (which refunds the message's credits). `via`: gateway that sent it. */
  finish(id: string, ok: boolean, error?: string, via?: string): Promise<void>;
  /** SMS with gateway failover (smsRouter). Without it, SMS goes through providers.sms like other channels. */
  sms?: { canSend(): Promise<boolean>; send(msg: { phone: string; body: string }): Promise<{ gateway: string }>; flush(): Promise<unknown> };
  /** Decrypted provider keys from the Super admin page. */
  settingsFor(channel: string): Promise<Settings>;
  providers: Record<string, Send>;
  /** Channels this job may send on. */
  channels: string[];
  batch?: number;
  concurrency?: number;
  /** Stop claiming new batches after this long, so one run never overlaps the next minute's. */
  budgetMs?: number;
  now?: () => number;
}

export interface JobResult { sent: number; failed: number; skipped: string[] }

/**
 * WhatsApp waits until its provider is chosen (Era is checking Beem's WhatsApp offer); its messages stay
 * queued, already paid for, and go out once 'whatsapp' is added here with a matching provider.
 */
export const SENDING_CHANNELS = ['sms'];

export async function runSendJob(d: JobDeps): Promise<JobResult> {
  const now = d.now ?? Date.now;
  const start = now();
  const batch = d.batch ?? 50;
  const out: JobResult = { sent: 0, failed: 0, skipped: [] };

  // Only claim channels whose keys are set; the rest stay queued for a later run.
  const settings: Record<string, Settings> = {};
  const ready: string[] = [];
  for (const ch of d.channels) {
    if (ch === 'sms' && d.sms) {
      let ok = false;
      try { ok = await d.sms.canSend(); } catch (e) { console.error('send-messages: sms keys unreadable', e); }
      if (ok) ready.push(ch); else out.skipped.push(ch);
      continue;
    }
    if (!d.providers[ch]) { out.skipped.push(ch); continue; }
    try { settings[ch] = await d.settingsFor(ch); } catch (e) { console.error(`send-messages: ${ch} keys unreadable`, e); }
    if (hasKeys(ch, settings[ch])) ready.push(ch); else out.skipped.push(ch);
  }
  if (!ready.length) return out;

  while (now() - start < (d.budgetMs ?? 40_000)) {
    const claimed = await d.claim(ready, batch);
    if (!claimed.length) break;
    await pool(claimed, d.concurrency ?? 5, async (m) => {
      let error: string | undefined;
      let via: string | undefined;
      try {
        if (m.opted_out) throw new Error('contact opted out');
        if (!m.phone) throw new Error('contact has no phone number');
        const msg = { phone: m.phone, body: m.body };
        const r = m.channel === 'sms' && d.sms ? await d.sms.send(msg) : await d.providers[m.channel](settings[m.channel], msg);
        via = (r && typeof r === 'object' && r.gateway) || undefined;
      } catch (e) {
        error = String((e as Error)?.message ?? e);
      }
      try {
        await d.finish(m.id, !error, error, via);
        if (error) out.failed++; else out.sent++;
      } catch (e) {
        // Left in 'sending'; claim_messages fails and refunds it after 15 minutes.
        console.error(`send-messages: could not record ${m.id}`, e);
      }
    });
    if (claimed.length < batch) break;
  }
  await d.sms?.flush();
  return out;
}

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  const worker = async () => { while (i < items.length) await fn(items[i++]); };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

/** Constant-time comparison for the job secret. */
export function sameSecret(a: string | null, b: string | undefined): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
