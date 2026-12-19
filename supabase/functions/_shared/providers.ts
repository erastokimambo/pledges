// Message providers. Each takes the decrypted settings a super admin saved on the Super admin page
// (never env vars or code) and throws on any failure.

export type Settings = Record<string, string>;
/** Resolves when the gateway took the message; may name the gateway that sent it (the sms channel does). */
export type Send = (settings: Settings, msg: { phone: string; body: string }, fetchFn?: typeof fetch) => Promise<void | { gateway?: string }>;

/**
 * A gateway refused the message, so it surely did not go out (bad keys, rejected sender, 4xx, explicit
 * failure in the reply). Only these may be retried on another gateway. Anything else (no answer, timeout,
 * dropped connection, 5xx) may still have been delivered, so it is never retried elsewhere: no double texts.
 */
export class Refused extends Error {
  readonly refused = true;
}
export const isRefused = (e: unknown): boolean => !!(e as Refused)?.refused;
/** 2xx/4xx answers are the gateway's own verdict; 5xx might have been sent before the error. */
const verdict = (status: number, message: string) => (status >= 500 ? new Error(message) : new Refused(message));

/** Sender name shown on SMS. It must be registered and approved in the Beem Africa dashboard. */
export const DEFAULT_SMS_SENDER = 'Velaro Events';
/** A gateway that has not answered by then counts as "unknown" (never retried on another gateway). */
export const GATEWAY_TIMEOUT_MS = 20_000;
export const BEEM_SMS_URL = 'https://apisms.beem.africa/v1/send';

/** 07xx / +2557xx / 2557xx -> 2557xx (digits only, as Beem and WhatsApp expect). */
export function toMsisdn(phone: string): string {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '255' + d.slice(1);
  if (!/^\d{10,15}$/.test(d)) throw new Error(`bad phone number ${phone}`);
  return d;
}

/** Beem Africa SMS (https://beem.africa). Keys: apiKey, secretKey; senderId defaults to "Velaro Events". */
export const beem: Send = async (settings, { phone, body }, fetchFn = fetch) => {
  if (!settings?.apiKey || !settings?.secretKey) throw new Refused('Beem SMS keys not set');
  const res = await fetchFn(settings.endpoint || BEEM_SMS_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${settings.apiKey}:${settings.secretKey}`) },
    body: JSON.stringify({
      source_addr: settings.senderId || DEFAULT_SMS_SENDER,
      schedule_time: '',
      encoding: 0,
      message: body,
      recipients: [{ recipient_id: 1, dest_addr: toMsisdn(phone) }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  // Beem answers { successful: true, code: 100, message: "Message Submitted Successfully", ... }
  if (!res.ok || data.successful === false || (data.code != null && Number(data.code) !== 100)) {
    throw verdict(res.status, `Beem SMS ${res.status}${data.code ? ` code ${data.code}` : ''}${data.message ? `: ${data.message}` : ''}`);
  }
};

export const NEXTSMS_URL = 'https://messaging-service.co.tz/api/sms/v2/text/single';

/** NextSMS (https://nextsms.co.tz/api-docs), API v2. Keys: apiToken, senderId (must match the approved sender exactly). */
export const nextsms: Send = async (settings, { phone, body }, fetchFn = fetch) => {
  if (!settings?.apiToken || !settings?.senderId) throw new Refused('NextSMS keys not set');
  const res = await fetchFn(settings.endpoint || NEXTSMS_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${settings.apiToken}` },
    body: JSON.stringify({ from: settings.senderId, to: toMsisdn(phone), text: body }),
  });
  const data = await res.json().catch(() => ({}));
  // { messages: [{ to, status: { groupName: "PENDING" | "REJECTED", name, description }, messageId, ... }] }
  const first = Array.isArray(data?.messages) ? data.messages[0] : undefined;
  if (!res.ok || !first || ['REJECTED', 'FAILED', 'UNDELIVERABLE'].includes(String(first.status?.groupName ?? '').toUpperCase())) {
    const why = first?.status?.description ?? first?.status?.name ?? data?.message ?? '';
    const fields = data?.errors && typeof data.errors === 'object' ? Object.values(data.errors).flat().join(' ') : '';
    // A 2xx without a readable messages list is unclear (it may have been accepted): not retried elsewhere.
    const msg = `NextSMS ${res.status}${why ? `: ${why}` : ''}${fields ? ` (${fields})` : ''}`;
    throw res.ok && !first ? new Error(msg) : verdict(res.status, msg);
  }
};

/** One SMS gateway's keys, picked by settings.gateway (Beem unless 'nextsms'). Failover lives in smsRouter.ts. */
export const sms: Send = (settings, msg, fetchFn) => (settings?.gateway === 'nextsms' ? nextsms : beem)(settings, msg, fetchFn);

export const SMS_GATEWAYS = ['beem', 'nextsms'] as const;
export type SmsGateway = typeof SMS_GATEWAYS[number];
/** Where each gateway's keys are saved (Beem's card id 'sms' predates NextSMS). */
export const GATEWAY_CARD: Record<SmsGateway, string> = { beem: 'sms', nextsms: 'nextsms' };
export const SMS_GATEWAY_SEND: Record<SmsGateway, Send> = { beem, nextsms };
export const gatewayHasKeys = (g: SmsGateway, s: Settings | undefined) => hasKeys('sms', { ...s, gateway: g });

/** WhatsApp Business Cloud API. Business-initiated messages need an approved template in production. */
export const whatsapp: Send = async (settings, { phone, body }, fetchFn = fetch) => {
  if (!settings?.accessToken || !settings?.phoneNumberId) throw new Error('WhatsApp keys not set');
  const res = await fetchFn(`https://graph.facebook.com/v21.0/${settings.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.accessToken}` },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: toMsisdn(phone), type: 'text', text: { body } }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(`WhatsApp ${res.status}${data.error?.message ? `: ${data.error.message}` : ''}`);
  }
};

// `sms` is the channel (routes to the chosen gateway); `nextsms` lets the admin page test that card's keys directly.
export const providers: Record<string, Send> = { sms, whatsapp, nextsms };

/** Fields a super admin may save for each provider. */
export const PROVIDER_FIELDS: Record<string, string[]> = {
  sms: ['apiKey', 'secretKey', 'senderId', 'endpoint'], // Beem Africa
  nextsms: ['apiToken', 'senderId', 'endpoint'],
  whatsapp: ['accessToken', 'phoneNumberId', 'verifyToken'],
  payments: ['clientId', 'clientSecret'],
};

/** Names for extra secrets a super admin adds by hand (like GitHub repository secrets). */
export const SECRET_NAME = /^[A-Za-z][A-Za-z0-9_]{0,49}$/;
export const MAX_SECRETS = 30;

/** Keys a channel needs before messages can go out. */
const REQUIRED: Record<string, string[]> = {
  sms: ['apiKey', 'secretKey'], nextsms: ['apiToken', 'senderId'], whatsapp: ['accessToken', 'phoneNumberId'],
};
export const hasKeys = (ch: string, s: Settings | undefined) =>
  (REQUIRED[ch === 'sms' && s?.gateway === 'nextsms' ? 'nextsms' : ch] ?? []).every((k) => typeof s?.[k] === 'string' && s[k].length > 0);
