// Message providers. Each takes the decrypted settings a super admin saved on the Super admin page
// (never env vars or code) and throws on any failure.

export type Settings = Record<string, string>;
export type Send = (settings: Settings, msg: { phone: string; body: string }, fetchFn?: typeof fetch) => Promise<void>;

/** Sender name shown on SMS. It must be registered and approved in the Beem Africa dashboard. */
export const DEFAULT_SMS_SENDER = 'Mdala';
export const BEEM_SMS_URL = 'https://apisms.beem.africa/v1/send';

/** 07xx / +2557xx / 2557xx -> 2557xx (digits only, as Beem and WhatsApp expect). */
export function toMsisdn(phone: string): string {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '255' + d.slice(1);
  if (!/^\d{10,15}$/.test(d)) throw new Error(`bad phone number ${phone}`);
  return d;
}

/** Beem Africa SMS (https://beem.africa). Keys: apiKey, secretKey; senderId defaults to "Mdala". */
export const sms: Send = async (settings, { phone, body }, fetchFn = fetch) => {
  if (!settings?.apiKey || !settings?.secretKey) throw new Error('Beem SMS keys not set');
  const res = await fetchFn(settings.endpoint || BEEM_SMS_URL, {
    method: 'POST',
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
    throw new Error(`Beem SMS ${res.status}${data.code ? ` code ${data.code}` : ''}${data.message ? `: ${data.message}` : ''}`);
  }
};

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

export const providers: Record<string, Send> = { sms, whatsapp };

/** Fields a super admin may save for each provider. */
export const PROVIDER_FIELDS: Record<string, string[]> = {
  sms: ['apiKey', 'secretKey', 'senderId', 'endpoint'],
  whatsapp: ['accessToken', 'phoneNumberId', 'verifyToken'],
  payments: ['clientId', 'clientSecret'],
};

/** Names for extra secrets a super admin adds by hand (like GitHub repository secrets). */
export const SECRET_NAME = /^[A-Za-z][A-Za-z0-9_]{0,49}$/;
export const MAX_SECRETS = 30;

/** Keys a channel needs before messages can go out. */
const REQUIRED: Record<string, string[]> = { sms: ['apiKey', 'secretKey'], whatsapp: ['accessToken', 'phoneNumberId'] };
export const hasKeys = (ch: string, s: Settings | undefined) =>
  (REQUIRED[ch] ?? []).every((k) => typeof s?.[k] === 'string' && s[k].length > 0);
