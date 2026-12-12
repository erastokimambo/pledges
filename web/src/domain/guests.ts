// Guest invitations: who opened their card, who answered, who arrived, how each card was sent,
// the event's setup steps, and guest search for the door. No browser or backend in here, so it is tested.

import type { CardDoc, Channel, ContactDoc, ContactGroup, MessageDoc } from './types';
import { haystack, matches } from './search';

export type Rsvp = 'yes' | 'maybe' | 'no' | 'pending';
export const RSVPS: Rsvp[] = ['yes', 'maybe', 'no', 'pending'];
export const rsvpOf = (c: Pick<CardDoc, 'rsvp'>): Rsvp => (c.rsvp && c.rsvp !== 'pending' ? c.rsvp : 'pending');

export interface GuestStats {
  cards: number;
  people: number;
  opened: number;
  rsvp: Record<Rsvp, number>;
  /** People in through the door, and cards with at least one person in. */
  arrived: number;
  arrivedCards: number;
}

export function guestStats(cards: CardDoc[]): GuestStats {
  const rsvp: Record<Rsvp, number> = { yes: 0, maybe: 0, no: 0, pending: 0 };
  let people = 0, opened = 0, arrived = 0, arrivedCards = 0;
  for (const c of cards) {
    rsvp[rsvpOf(c)] += 1;
    people += c.headcount ?? 0;
    if (c.openedAt || (c.rsvp && c.rsvp !== 'pending')) opened += 1;
    arrived += c.checkedIn ?? 0;
    if ((c.checkedIn ?? 0) > 0) arrivedCards += 1;
  }
  return { cards: cards.length, people, opened, rsvp, arrived, arrivedCards };
}

/** Whole-number percent, 0 when there is nothing to divide by. */
export const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

export interface Sent { status: MessageDoc['status']; at: string; times: number }
export interface Delivery { sms?: Sent; whatsapp?: Sent }

/**
 * How each guest's card went out, by contact: the latest card message per channel (with how many were sent),
 * plus WhatsApp shares from the committee's own phone (cards.whatsappSharedAt).
 */
export function deliveryByContact(messages: MessageDoc[], cards: CardDoc[] = []): Map<string, Delivery> {
  const out = new Map<string, Delivery>();
  const put = (contactId: string, ch: Channel, s: Sent) => {
    const d = out.get(contactId) ?? {};
    const cur = d[ch];
    // A sent message beats a newer failed one; among equals, the newest wins.
    const better = !cur ? true : (s.status === 'sent') !== (cur.status === 'sent') ? s.status === 'sent' : s.at > cur.at;
    d[ch] = { ...(better ? s : cur!), times: (cur?.times ?? 0) + s.times };
    out.set(contactId, d);
  };
  for (const m of messages) {
    if (m.kind !== 'card') continue;
    put(m.contactId, m.channel, { status: m.status, at: m.sentAt ?? m.createdAt, times: 1 });
  }
  for (const c of cards) {
    if (c.whatsappSharedAt) put(c.contactId, 'whatsapp', { status: 'sent', at: c.whatsappSharedAt, times: 1 });
  }
  return out;
}

export const wasSent = (s?: Sent) => !!s && s.status !== 'failed';

// ---------------------------------------------------------------- filters (Cards page)

export interface GuestFilter {
  group?: ContactGroup | '';
  rsvp?: Rsvp | '';
  opened?: 'yes' | 'no' | '';
  sms?: 'yes' | 'no' | '';
  whatsapp?: 'yes' | 'no' | '';
  arrived?: 'yes' | 'no' | '';
  /** Sent by SMS or WhatsApp. */
  sent?: 'yes' | 'no' | '';
}
export const FILTER_KEYS = ['group', 'rsvp', 'opened', 'sent', 'sms', 'whatsapp', 'arrived'] as const;

export function filterCards(cards: CardDoc[], f: GuestFilter, contactById: Map<string, ContactDoc>, delivery: Map<string, Delivery>): CardDoc[] {
  const yn = (want: string | undefined, v: boolean) => !want || (want === 'yes') === v;
  return cards.filter((c) => {
    const d = delivery.get(c.contactId);
    return (!f.group || contactById.get(c.contactId)?.group === f.group)
      && (!f.rsvp || rsvpOf(c) === f.rsvp)
      && yn(f.opened, !!c.openedAt || rsvpOf(c) !== 'pending')
      && yn(f.sms, wasSent(d?.sms))
      && yn(f.whatsapp, wasSent(d?.whatsapp))
      && yn(f.sent, wasSent(d?.sms) || wasSent(d?.whatsapp))
      && yn(f.arrived, (c.checkedIn ?? 0) > 0);
  });
}

// ---------------------------------------------------------------- activity feed

export type ActivityKind = 'opened' | 'rsvp' | 'arrived';
export interface Activity { kind: ActivityKind; at: string; cardId: string; name: string; rsvp?: Rsvp; people?: number }

/** Latest guest activity first: cards opened, answers, arrivals. */
export function guestActivity(cards: CardDoc[], limit = 10): Activity[] {
  const out: Activity[] = [];
  for (const c of cards) {
    const name = c.guestName ?? '';
    if (c.openedAt) out.push({ kind: 'opened', at: c.openedAt, cardId: c.id, name });
    if (c.rsvpAt && rsvpOf(c) !== 'pending') out.push({ kind: 'rsvp', at: c.rsvpAt, cardId: c.id, name, rsvp: rsvpOf(c) });
    if (c.arrivedAt) out.push({ kind: 'arrived', at: c.arrivedAt, cardId: c.id, name, people: c.checkedIn });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

// ---------------------------------------------------------------- event steps

export type StepId = 'guests' | 'cards' | 'sent' | 'answers' | 'checkin';
export interface Step { id: StepId; done: boolean; n: number; of: number; link: string }

/**
 * The five steps from guest list to the door. A step is done when (nearly) everyone is through it:
 * answers count as done at 80% because some guests never reply; the last is done once guests arrive.
 */
export function eventSteps(input: { contacts: ContactDoc[]; cards: CardDoc[]; delivery: Map<string, Delivery> }): Step[] {
  const { contacts, cards, delivery } = input;
  const withCard = new Set(cards.map((c) => c.contactId));
  const sent = cards.filter((c) => { const d = delivery.get(c.contactId); return wasSent(d?.sms) || wasSent(d?.whatsapp); }).length;
  const answered = cards.filter((c) => rsvpOf(c) !== 'pending').length;
  return [
    { id: 'guests', done: contacts.length > 0, n: contacts.length, of: contacts.length, link: 'contacts' },
    { id: 'cards', done: contacts.length > 0 && contacts.every((c) => withCard.has(c.id)), n: withCard.size, of: contacts.length, link: 'cards' },
    { id: 'sent', done: cards.length > 0 && sent === cards.length, n: sent, of: cards.length, link: 'cards?sent=no' },
    { id: 'answers', done: cards.length > 0 && answered >= Math.ceil(cards.length * 0.8), n: answered, of: cards.length, link: 'cards?rsvp=pending' },
    // The day itself: done once guests start arriving through check-in.
    { id: 'checkin', done: cards.some((c) => (c.checkedIn ?? 0) > 0), n: cards.filter((c) => (c.checkedIn ?? 0) > 0).length, of: cards.length, link: 'checkin' },
  ];
}

// ---------------------------------------------------------------- the door

export interface DoorGuest { code: string; guestName: string; phone?: string; headcount: number; checkedIn: number }

/** Guests matching what the usher typed: every word in the name in any order, or the phone's last digits. */
export function findGuests<G extends DoorGuest>(guests: G[], query: string, limit = 8): G[] {
  const q = query.trim();
  if (q.length < 2) return [];
  return guests.filter((g) => matches(q, haystack([g.guestName, g.phone, g.code]))).slice(0, limit);
}

/** Arrivals by card size: "1-person cards 0 of 1 in, 2-person cards 6 of 308 in". */
export function bySize(guests: DoorGuest[]): { size: number; cards: number; seats: number; inside: number }[] {
  const m = new Map<number, { size: number; cards: number; seats: number; inside: number }>();
  for (const g of guests) {
    const r = m.get(g.headcount) ?? { size: g.headcount, cards: 0, seats: 0, inside: 0 };
    r.cards += 1; r.seats += g.headcount; r.inside += g.checkedIn;
    m.set(g.headcount, r);
  }
  return [...m.values()].sort((a, b) => a.size - b.size);
}

export type GuestListId = 'attended' | 'opened' | 'notOpened' | 'yes' | 'maybe' | 'no' | 'pending';
export const GUEST_LISTS: GuestListId[] = ['attended', 'opened', 'yes', 'maybe', 'no', 'pending', 'notOpened'];
/** The Cards page filter behind each list (?rsvp=…, ?opened=…, ?arrived=…). */
export const GUEST_LIST_FILTER: Record<GuestListId, string> = {
  attended: 'arrived=yes', opened: 'opened=yes', notOpened: 'opened=no', yes: 'rsvp=yes', maybe: 'rsvp=maybe', no: 'rsvp=no', pending: 'rsvp=pending',
};
export interface GuestLine { cardId: string; name: string; people: number; at?: string }

/**
 * Who is behind each guest ring: came (first arrival first), opened their card, confirmed, maybe, won't attend,
 * no answer yet, and not opened. Names from the contact, else the name on the card. Sorted by when, then name.
 */
export function guestLists(cards: CardDoc[], contactById: Map<string, ContactDoc>): Record<GuestListId, GuestLine[]> {
  const out = Object.fromEntries(GUEST_LISTS.map((k) => [k, [] as GuestLine[]])) as Record<GuestListId, GuestLine[]>;
  for (const c of cards) {
    const name = contactById.get(c.contactId)?.name || c.guestName || c.code;
    const line = (at?: string, people = c.headcount): GuestLine => ({ cardId: c.id, name, people, at });
    if (c.checkedIn > 0) out.attended.push(line(c.arrivedAt, c.checkedIn));
    if (c.openedAt) out.opened.push(line(c.openedAt)); else out.notOpened.push(line());
    const r = rsvpOf(c);
    out[r].push(line(r === 'pending' ? undefined : c.rsvpAt));
  }
  for (const k of GUEST_LISTS) out[k].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '') || a.name.localeCompare(b.name));
  return out;
}
