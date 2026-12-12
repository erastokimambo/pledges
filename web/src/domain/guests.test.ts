import { describe, it, expect } from 'vitest';
import { bySize, deliveryByContact, eventSteps, filterCards, findGuests, guestActivity, guestLists, guestStats, pct } from './guests';
import { nextReminderDay, summaryText } from './autoMessages';
import type { CardDoc, ContactDoc, EventDoc, MessageDoc, PaymentDoc, PledgeDoc } from './types';

const card = (id: string, contactId: string, extra: Partial<CardDoc> = {}): CardDoc =>
  ({ id, code: id, eventId: 'e', contactId, type: 'double', headcount: 2, checkedIn: 0, guestName: `Guest ${id}`, createdAt: '', ...extra });
const contact = (id: string, group: ContactDoc['group'] = 'friends'): ContactDoc =>
  ({ id, eventId: 'e', name: `Name ${id}`, phone: `+25571200000${id.slice(-1)}`, group, createdAt: '' });
const msg = (contactId: string, channel: MessageDoc['channel'], status: MessageDoc['status'], at: string, kind: MessageDoc['kind'] = 'card'): MessageDoc =>
  ({ id: `${contactId}${channel}${at}`, eventId: 'e', contactId, channel, kind, body: '', status, createdAt: at, sentAt: status === 'sent' ? at : undefined });

const cards = [
  card('A', 'k1', { openedAt: '2026-12-01T10:00:00Z', rsvp: 'yes', rsvpAt: '2026-12-01T10:05:00Z', checkedIn: 2, arrivedAt: '2026-12-20T15:00:00Z' }),
  card('B', 'k2', { rsvp: 'maybe', rsvpAt: '2026-12-02T09:00:00Z' }), // answered without the open being recorded
  card('C', 'k3', { openedAt: '2026-12-03T08:00:00Z', headcount: 1 }),
  card('D', 'k4', { rsvp: 'no', rsvpAt: '2026-12-04T08:00:00Z', openedAt: '2026-12-04T07:00:00Z' }),
  card('E', 'k5'),
];
const contacts = ['k1', 'k2', 'k3', 'k4', 'k5'].map((id) => contact(id, id === 'k5' ? 'in_laws' : 'friends'));
const contactById = new Map(contacts.map((c) => [c.id, c]));

describe('guest stats', () => {
  it('counts opened, answers and arrivals', () => {
    const s = guestStats(cards);
    expect(s).toMatchObject({ cards: 5, people: 9, opened: 4, arrived: 2, arrivedCards: 1 });
    expect(s.rsvp).toEqual({ yes: 1, maybe: 1, no: 1, pending: 2 });
    expect(pct(s.opened, s.cards)).toBe(80);
    expect(pct(1, 0)).toBe(0);
  });
});

describe('delivery', () => {
  const messages = [
    msg('k1', 'sms', 'failed', '2026-12-05T10:00:00Z'),
    msg('k1', 'sms', 'sent', '2026-12-04T10:00:00Z'),
    msg('k2', 'sms', 'queued', '2026-12-05T10:00:00Z'),
    msg('k3', 'sms', 'sent', '2026-12-05T10:00:00Z', 'reminder'), // not a card
  ];
  const d = deliveryByContact(messages, [card('A', 'k1', { whatsappSharedAt: '2026-12-06T10:00:00Z' })]);
  it('keeps the sent message over a newer failed one and counts sends', () => {
    expect(d.get('k1')?.sms).toEqual({ status: 'sent', at: '2026-12-04T10:00:00Z', times: 2 });
    expect(d.get('k1')?.whatsapp?.status).toBe('sent');
    expect(d.get('k2')?.sms?.status).toBe('queued');
    expect(d.has('k3')).toBe(false);
  });
  it('filters by group, answer, opened and sent', () => {
    const ids = (f: Parameters<typeof filterCards>[1]) => filterCards(cards, f, contactById, d).map((c) => c.id);
    expect(ids({ group: 'in_laws' })).toEqual(['E']);
    expect(ids({ rsvp: 'pending' })).toEqual(['C', 'E']);
    expect(ids({ opened: 'no' })).toEqual(['E']);
    expect(ids({ sms: 'yes' })).toEqual(['A', 'B']);
    expect(ids({ sent: 'no' })).toEqual(['C', 'D', 'E']);
    expect(ids({ arrived: 'yes', whatsapp: 'yes' })).toEqual(['A']);
  });
  it('builds the five steps', () => {
    const steps = eventSteps({ contacts, cards, delivery: d });
    expect(steps.map((s) => [s.id, s.done, s.n, s.of])).toEqual([
      ['guests', true, 5, 5], ['cards', true, 5, 5], ['sent', false, 2, 5], ['answers', false, 3, 5], ['checkin', true, 1, 5],
    ]);
  });
});

describe('activity and the door', () => {
  it('lists the newest activity first', () => {
    const a = guestActivity(cards, 3);
    expect(a.map((x) => `${x.kind}:${x.cardId}`)).toEqual(['arrived:A', 'rsvp:D', 'opened:D']);
  });
  const guests = [
    { code: 'ABCD2345', guestName: 'Juma Hamisi', phone: '+255712345678', headcount: 2, checkedIn: 1 },
    { code: 'EFGH2345', guestName: 'Asha Juma', phone: '+255754000111', headcount: 1, checkedIn: 0 },
    { code: 'JKLM2345', guestName: 'Neema', headcount: 2, checkedIn: 2 },
  ];
  it('finds guests by name words in any order, phone or code', () => {
    expect(findGuests(guests, 'juma').map((g) => g.code)).toEqual(['ABCD2345', 'EFGH2345']);
    expect(findGuests(guests, 'juma asha').map((g) => g.code)).toEqual(['EFGH2345']);
    expect(findGuests(guests, '0712 345 678').map((g) => g.code)).toEqual(['ABCD2345']);
    expect(findGuests(guests, 'jklm').map((g) => g.code)).toEqual(['JKLM2345']);
    expect(findGuests(guests, 'j')).toEqual([]);
  });
  it('splits arrivals by card size', () => {
    expect(bySize(guests)).toEqual([{ size: 1, cards: 1, seats: 1, inside: 0 }, { size: 2, cards: 2, seats: 4, inside: 3 }]);
  });
});

describe('automatic messages', () => {
  it('writes the same summary as the database', () => {
    // Same numbers as supabase/tests/tracking_auto_messages.test.sql.
    const pledges = [{ id: 'ap1', contactId: 'a1', amount: 100000 }, { id: 'ap2', contactId: 'a2', amount: 50000 }, { id: 'ap3', contactId: 'a3', amount: 20000 }] as PledgeDoc[];
    const p = (id: string, amount: number, to: Partial<PaymentDoc>) => ({ id, amount, status: 'matched', receivedAt: '', createdAt: '2027-04-10T08:00:00Z', ...to }) as PaymentDoc;
    const payments = [p('1', 60000, { pledgeId: 'ap1' }), p('2', 50000, { contactId: 'a2' }), p('3', 1000, { contactId: 'a3' }), p('4', 100, { contactId: 'a2', receivedAt: '2027-04-17' })];
    const text = summaryText({ event: { name: 'Harusi ya Neema' } as EventDoc, pledges, payments, cards: [] }, new Date('2027-04-17T17:00:00Z'));
    expect(text).toBe('Harusi ya Neema, 17 Apr 2027. Leo: TZS 100 (malipo 1). Jumla: TZS 111,100 kati ya ahadi TZS 170,000, salio TZS 58,900.');
  });
  it('knows the next reminder day', () => {
    expect(nextReminderDay({ reminderMode: 'off' }, '2027-05-01', '2027-04-10')).toBeNull();
    expect(nextReminderDay({ reminderMode: 'weekly' }, '2027-05-01', '2027-04-10')).toBe('2027-04-10');
    expect(nextReminderDay({ reminderMode: 'weekly', lastReminderOn: '2027-04-10' }, '2027-05-01', '2027-04-12')).toBe('2027-04-17');
    expect(nextReminderDay({ reminderMode: 'every_3_days', lastReminderOn: '2027-04-29' }, '2027-05-01', '2027-04-30')).toBeNull();
  });
});

describe('guestLists', () => {
  const mk = (id: string, extra: Partial<CardDoc>): CardDoc => ({ id, code: id, eventId: 'e', contactId: `k${id}`, type: 'double', headcount: 2, checkedIn: 0, createdAt: '', ...extra });
  const contacts = new Map([['k1', { name: 'Asha' }], ['k2', { name: 'Baraka' }]] as [string, ContactDoc][]);
  const lists = guestLists([
    mk('1', { rsvp: 'yes', rsvpAt: '2026-01-02', openedAt: '2026-01-01', checkedIn: 2, arrivedAt: '2026-02-01T10:00' }),
    mk('2', { rsvp: 'no', rsvpAt: '2026-01-03', openedAt: '2026-01-03' }),
    mk('3', { guestName: 'Card name' }),
  ], contacts);
  it('puts each guest in the lists behind the rings', () => {
    expect(lists.attended.map((g) => [g.name, g.people])).toEqual([['Asha', 2]]);
    expect(lists.opened.map((g) => g.name)).toEqual(['Asha', 'Baraka']);
    expect(lists.notOpened.map((g) => g.name)).toEqual(['Card name']);
    expect(lists.yes.map((g) => g.name)).toEqual(['Asha']);
    expect(lists.no.map((g) => g.name)).toEqual(['Baraka']);
    expect(lists.pending.map((g) => g.name)).toEqual(['Card name']);
    expect(lists.maybe).toEqual([]);
  });
});
