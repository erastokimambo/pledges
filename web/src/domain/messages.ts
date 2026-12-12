// Message templates and placeholder filling, shared by the Messages page and the MCP server.

import type { Channel, MessageKind } from './types';
import { tzs } from './money';

export const TEMPLATES: Record<MessageKind, { sw: string; en: string }> = {
  pledge_request: {
    sw: 'Habari {name}, unakaribishwa kuchangia {event}, tarehe {date}. Tafadhali tujulishe ahadi yako. Asante!',
    en: 'Hello {name}, you are invited to contribute to {event} on {date}. Please let us know your pledge. Thank you!',
  },
  reminder: {
    sw: 'Habari {name}, kumbusho la ahadi yako ya {event}: ahadi {pledged}, umelipa {paid}, salio {balance}. Asante!',
    en: 'Hello {name}, a reminder for {event}: pledged {pledged}, paid {paid}, balance {balance}. Thank you!',
  },
  card: { sw: 'Habari {name}, karibu {event}! Hii ni kadi yako ya mwaliko: {link}', en: 'Welcome {name}! Your invitation card for {event}: {link}' },
  thank_you: { sw: 'Asante sana {name} kwa mchango wako wa {paid} kwa {event}. Mungu akubariki!', en: 'Thank you {name} for your contribution of {paid} to {event}.' },
  acknowledgement: {
    sw: 'Asante {name}! Tumepokea mchango wako kwa {event}. Umelipa {paid} kati ya {pledged}, salio {balance}.',
    en: 'Thank you {name}! We received your contribution to {event}. Paid {paid} of {pledged}, balance {balance}.',
  },
  summary: { sw: '', en: '' },
  // Sent by the database's daily job to the owner, never typed by the committee.
  archive_reminder: { sw: '', en: '' },
  other: { sw: '', en: '' },
};

/** Sent as a 'card' message to guests who have not answered their invitation yet. */
export const RSVP_REMINDER = {
  sw: 'Habari {name}, tafadhali thibitisha kuhudhuria {event} tarehe {date}. Kadi yako: {link}',
  en: 'Hello {name}, will you attend {event} on {date}? Please let us know. Your card: {link}',
};

export interface FillValues {
  name: string; // full contact name; only the first name is used
  event: string;
  date: string; // already formatted for display
  pledged: number;
  paid: number;
  link?: string;
}

/** Fills {name} {event} {date} {pledged} {paid} {balance} {link}. SMS gets the opt-out line. */
export function fillTemplate(body: string, v: FillValues, channel: Channel): string {
  return (
    body
      .replaceAll('{name}', v.name.split(' ')[0])
      .replaceAll('{event}', v.event)
      .replaceAll('{date}', v.date)
      .replaceAll('{pledged}', tzs(v.pledged))
      .replaceAll('{paid}', tzs(v.paid))
      .replaceAll('{balance}', tzs(Math.max(0, v.pledged - v.paid)))
      .replaceAll('{link}', v.link ?? '') + (channel === 'sms' ? ' STOP kujiondoa' : '')
  );
}

// GSM 03.38: the basic set costs 1, the extension set 2; anything else makes the SMS Unicode.
const GSM = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà");
const GSM_EXT = new Set('^{}\\[~]|€\f');

/**
 * Credits one message costs: SMS parts (160 plain / 70 Unicode characters, 153 / 67 per part when split),
 * or 1 for WhatsApp. Same rule as private.message_credits in supabase/migrations, which is what charges.
 */
export function messageCredits(channel: Channel, body: string): number {
  if (channel === 'whatsapp' || !body) return 1;
  return smsCount(body).parts;
}

/** Characters one SMS holds, characters this text uses and the SMS parts it is sent as (for the "123/160" counter). */
export function smsCount(body: string): { used: number; limit: number; parts: number } {
  let units = 0;
  for (const ch of body) {
    if (GSM.has(ch)) units += 1;
    else if (GSM_EXT.has(ch)) units += 2;
    else {
      const n = body.length; // UTF-16 units, as phones count them (an emoji is 2)
      return { used: n, limit: 70, parts: n <= 70 ? 1 : Math.ceil(n / 67) };
    }
  }
  return { used: units, limit: 160, parts: units <= 160 ? 1 : Math.ceil(units / 153) };
}

/** Thrown when an event has too few credits for a batch of messages. */
export class NotEnoughCredits extends Error {
  readonly channel: Channel;
  readonly needed: number;
  readonly left: number;
  constructor(channel: Channel, needed: number, left: number) {
    super(`Not enough ${channel === 'sms' ? 'SMS' : 'WhatsApp'} credits: ${needed} needed, ${left} left.`);
    this.channel = channel;
    this.needed = needed;
    this.left = left;
  }
}
