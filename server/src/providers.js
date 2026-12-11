// Message providers. Each takes decrypted settings from the super admin page.
// Add a Tanzanian SMS gateway here once one is chosen; the shape stays the same.

export const providers = {
  /** Generic HTTP SMS gateway (e.g. Beem Africa style JSON API). */
  async sms(settings, { phone, body }) {
    if (!settings?.apiKey) throw new Error('SMS keys not set');
    const url = settings.endpoint ?? 'https://apisms.beem.africa/v1/send';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(`${settings.apiKey}:${settings.secretKey}`).toString('base64'),
      },
      body: JSON.stringify({ source_addr: settings.senderId, encoding: 0, message: body, recipients: [{ recipient_id: 1, dest_addr: phone.replace('+', '') }] }),
    });
    if (!res.ok) throw new Error(`SMS gateway ${res.status}`);
  },

  /** WhatsApp Business Cloud API. Business-initiated messages need an approved template in production. */
  async whatsapp(settings, { phone, body }) {
    if (!settings?.accessToken) throw new Error('WhatsApp keys not set');
    const res = await fetch(`https://graph.facebook.com/v21.0/${settings.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.accessToken}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace('+', ''), type: 'text', text: { body } }),
    });
    if (!res.ok) throw new Error(`WhatsApp ${res.status}`);
  },
};
