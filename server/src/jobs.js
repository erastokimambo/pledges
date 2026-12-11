// Message sending job. Kept apart from index.js so it can be tested with a fake Firestore.

/** Thrown when a channel has no keys yet: the message stays queued instead of failing. */
export class NotConfigured extends Error {}

/**
 * Sends queued messages. Each message is claimed in a transaction (queued -> sending)
 * so two overlapping scheduler runs never send the same message twice.
 * Messages for a channel with no keys set stay queued and go out on a later run.
 */
export async function sendQueued({ db, providers, settingsFor, limit = 200, now = () => new Date().toISOString() }) {
  const queued = await db.collection('messages').where('status', '==', 'queued').limit(limit).get();
  const settings = {};
  let sent = 0, failed = 0, waiting = 0;
  for (const m of queued.docs) {
    const ch = m.get('channel');
    if (!providers[ch]) {
      await m.ref.update({ status: 'failed', error: `unknown channel ${ch}` });
      failed++;
      continue;
    }
    if (!(ch in settings)) {
      try { settings[ch] = await settingsFor(ch); } catch (e) { settings[ch] = e; }
    }
    if (settings[ch] instanceof Error || !hasKeys(ch, settings[ch])) { waiting++; continue; }

    const claimed = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(m.ref);
      if (fresh.get('status') !== 'queued') return false;
      tx.update(m.ref, { status: 'sending' });
      return true;
    });
    if (!claimed) continue;

    try {
      const contact = await db.doc(`contacts/${m.get('contactId')}`).get();
      if (contact.get('optedOut')) throw new Error('opted out');
      const phone = contact.get('phone');
      if (!phone) throw new Error('contact has no phone number');
      await providers[ch](settings[ch], { phone, body: m.get('body') });
      await m.ref.update({ status: 'sent', sentAt: now() });
      sent++;
    } catch (e) {
      await m.ref.update({ status: 'failed', error: String(e?.message ?? e) });
      failed++;
    }
  }
  return { sent, failed, waiting };
}

const REQUIRED = { sms: ['apiKey', 'secretKey'], whatsapp: ['accessToken', 'phoneNumberId'] };
function hasKeys(ch, s) {
  return (REQUIRED[ch] ?? []).every((k) => typeof s?.[k] === 'string' && s[k].length > 0);
}
