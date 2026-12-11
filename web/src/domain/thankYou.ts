// Automatic thank-yous: who gets one, and when. Mirrors private.thank_you_items / run_due_thank_yous in
// supabase/migrations/20261213020000_thank_you.sql, so the page can show the same list before it goes out.

import type { CardDoc, ContactDoc, EventDoc, PaymentDoc, PledgeDoc, ThankYouPlanDoc } from './types';
import { fillTemplate } from './messages';

export interface ThankYouRecipient {
  contact: ContactDoc;
  pledged: number;
  paid: number;
  came: boolean;
  body: string;
}

export const thankYouKey = (contactId: string) => `thank_you:${contactId}`;

/** Contributors who paid (matched or in review) and/or guests who checked in, with a phone and not opted out. */
export function thankYouRecipients(
  plan: Pick<ThankYouPlanDoc, 'includePaid' | 'includeGuests' | 'body' | 'channel'>,
  data: { event?: EventDoc; contacts: ContactDoc[]; pledges: PledgeDoc[]; payments: PaymentDoc[]; cards: CardDoc[] },
  formatDate: (iso?: string) => string,
): ThankYouRecipient[] {
  const pledgeContact = new Map(data.pledges.map((p) => [p.id, p.contactId]));
  const pledged = new Map<string, number>();
  for (const p of data.pledges) pledged.set(p.contactId, (pledged.get(p.contactId) ?? 0) + p.amount);
  const paid = new Map<string, number>();
  for (const p of data.payments) {
    if (p.status === 'unmatched') continue;
    const who = p.contactId ?? (p.pledgeId ? pledgeContact.get(p.pledgeId) : undefined);
    if (who) paid.set(who, (paid.get(who) ?? 0) + p.amount);
  }
  const came = new Set(data.cards.filter((c) => (c.checkedIn ?? 0) > 0).map((c) => c.contactId));

  return data.contacts
    .filter((c) => !c.optedOut && c.phone)
    .filter((c) => (plan.includePaid && (paid.get(c.id) ?? 0) > 0) || (plan.includeGuests && came.has(c.id)))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((c) => {
      const v = { pledged: pledged.get(c.id) ?? 0, paid: paid.get(c.id) ?? 0 };
      return {
        contact: c, ...v, came: came.has(c.id),
        body: fillTemplate(plan.body, { name: c.name, event: data.event?.name ?? '', date: formatDate(data.event?.date), ...v }, plan.channel),
      };
    });
}

/** The send date: the plan's own, or the day after the event. Empty when neither is known. */
export function thankYouDay(plan: Pick<ThankYouPlanDoc, 'sendOn'>, eventDate?: string): string {
  if (plan.sendOn) return plan.sendOn;
  const d = eventDate?.slice(0, 10);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const next = new Date(`${d}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** The moment the job sends (Tanzania is UTC+3 all year). */
export function thankYouDue(plan: Pick<ThankYouPlanDoc, 'sendOn' | 'sendHour'>, eventDate?: string): Date | null {
  const day = thankYouDay(plan, eventDate);
  if (!day) return null;
  return new Date(Date.parse(`${day}T00:00:00Z`) + (plan.sendHour - 3) * 3600_000);
}
