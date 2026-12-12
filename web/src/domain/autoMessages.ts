// Automatic messages: default texts, the daily summary, and what the settings page shows about the schedule.
// Mirrors private.event_summary / run_auto_messages_for in
// supabase/migrations/20261218000000_guest_tracking_auto_messages.sql.

import type { AutoMessagesDoc, CardDoc, EventDoc, PaymentDoc, PledgeDoc } from './types';
import { tzs } from './money';
import { guestStats } from './guests';

export const AUTO_TEMPLATES = {
  ack: {
    sw: 'Asante {name}! Tumepokea {amount} kwa {event}. Umelipa {paid} kati ya {pledged}, salio {balance}.',
    en: 'Thank you {name}! We received {amount} for {event}. Paid {paid} of {pledged}, balance {balance}.',
  },
  reminder: {
    sw: 'Habari {name}, tunakukumbusha ahadi yako ya {event}: uliahidi {pledged}, umelipa {paid}, salio {balance}. Asante!',
    en: 'Hello {name}, a reminder for {event}: pledged {pledged}, paid {paid}, balance {balance}. Thank you!',
  },
};

export function defaultAutoMessages(eventId: string, lang: 'sw' | 'en'): Omit<AutoMessagesDoc, 'createdAt'> {
  return {
    id: eventId, eventId,
    reminderMode: 'off', reminderChannel: 'sms', reminderHour: 10, reminderBody: AUTO_TEMPLATES.reminder[lang],
    ackEnabled: false, ackChannel: 'sms', ackBody: AUTO_TEMPLATES.ack[lang],
    summaryEnabled: false, summaryChannel: 'sms', summaryPhone: '', summaryHour: 20,
  };
}

/** '17 Apr 2027', like private.display_date. */
const dmy = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' });
/** YYYY-MM-DD in Tanzania time. */
export const tzDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Dar_es_Salaam' });

/** The one-line Swahili daily summary, the same text the database sends. */
export function summaryText(
  data: { event?: EventDoc; pledges: PledgeDoc[]; payments: PaymentDoc[]; cards: CardDoc[] },
  now: Date,
): string {
  const day = tzDay(now);
  const counted = data.payments.filter((p) => p.status !== 'unmatched' && (p.contactId || p.pledgeId));
  const pledged = data.pledges.reduce((s, p) => s + p.amount, 0);
  const paid = counted.reduce((s, p) => s + p.amount, 0);
  const today = data.payments.filter((p) => p.status !== 'unmatched'
    && (/^\d{4}-\d{2}-\d{2}/.test(p.receivedAt ?? '') ? p.receivedAt.slice(0, 10) : tzDay(new Date(p.createdAt))) === day);
  let text = `${data.event?.name ?? ''}, ${dmy(now)}. Leo: ${tzs(today.reduce((s, p) => s + p.amount, 0))} (malipo ${today.length}). `
    + `Jumla: ${tzs(paid)} kati ya ahadi ${tzs(pledged)}, salio ${tzs(Math.max(0, pledged - paid))}.`;
  const g = guestStats(data.cards);
  if (g.cards > 0) {
    text += ` Kadi ${g.cards}: zimefunguliwa ${data.cards.filter((c) => c.openedAt).length}, watakuja ${g.rsvp.yes}, labda ${g.rsvp.maybe}, hawaji ${g.rsvp.no}.`;
    if (g.arrived > 0) text += ` Wamefika ${g.arrived}.`;
  }
  return text;
}

/** The next day reminders go out (YYYY-MM-DD), or null when they are off or the event has passed. */
export function nextReminderDay(a: Pick<AutoMessagesDoc, 'reminderMode' | 'lastReminderOn'>, eventDate: string | undefined, today: string): string | null {
  if (a.reminderMode === 'off') return null;
  const gap = a.reminderMode === 'weekly' ? 7 : 3;
  let next = today;
  if (a.lastReminderOn) {
    const d = new Date(`${a.lastReminderOn}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + gap);
    const after = d.toISOString().slice(0, 10);
    if (after > next) next = after;
  }
  if (eventDate && next > eventDate.slice(0, 10)) return null;
  return next;
}
