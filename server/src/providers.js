// Message providers. Each takes the decrypted settings that a super admin saved on the
// Super admin page (never env vars or code), and throws on any failure.

/** Sender name shown on SMS. It must be registered and approved in the Beem Africa dashboard. */
export const DEFAULT_SMS_SENDER = 'Velaro Events';
export const BEEM_SMS_URL = 'https://apisms.beem.africa/v1/send';

/** 07xx / +2557xx / 2557xx -> 2557xx (digits only, as Beem and WhatsApp expect). */
export function toMsisdn(phone) {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '255' + d.slice(1);
  if (!/^\d{10,15}$/.test(d)) throw new Error(`bad phone number ${phone}`);
  return d;
}

export const providers = {
  /** Beem Africa SMS (https://beem.africa). Keys: apiKey, secretKey; senderId defaults to "Velaro Events". */
  async sms(settings, { phone, body }, fetchFn = fetch) {
    if (!settings?.apiKey || !settings?.secretKey) throw new Error('Beem SMS keys not set');
    const res = await fetchFn(settings.endpoint || BEEM_SMS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(`${settings.apiKey}:${settings.secretKey}`).toString('base64'),
      },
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
  },

  /** WhatsApp Business Cloud API. Business-initiated messages need an approved template in production. */
  async whatsapp(settings, { phone, body }, fetchFn = fetch) {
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
  },
};
