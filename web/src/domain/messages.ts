// Message templates and placeholder filling, shared by the Messages page and the MCP server.

import type { Channel, MessageKind } from './types';
import { tzs } from './money';

export const TEMPLATES: Record<MessageKind, { sw: string; en: string }> = {
  pledge_request: {
    sw: 'Habari {name}, unakaribishwa kuchangia {event}, tarehe {date}. Tafadhali tujulishe ahadi yako. Asante!',
    en: 'Hello {name}, you are invited to contribute to {event} on {date}. Please let us know your pledge. Thank you!',
  },
  reminder: {
    sw: 'Habari {name}, tunakukumbusha ahadi yako ya {event}: uliahidi {pledged}, umeshalipa {paid}, salio ni {balance}. Asante!',
    en: 'Hello {name}, a reminder for {event}: pledged {pledged}, paid {paid}, balance {balance}. Thank you!',
  },
  card: { sw: 'Habari {name}, karibu {event}! Hii ni kadi yako ya mwaliko: {link}', en: 'Welcome {name}! Your invitation card for {event}: {link}' },
  thank_you: { sw: 'Asante sana {name} kwa mchango wako wa {paid} kwa {event}. Mungu akubariki!', en: 'Thank you {name} for your contribution of {paid} to {event}.' },
  other: { sw: '', en: '' },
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
