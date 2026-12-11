import { describe, it, expect } from 'vitest';
import { thankYouDay, thankYouDue, thankYouRecipients } from './thankYou';
import type { CardDoc, ContactDoc, EventDoc, PaymentDoc, PledgeDoc } from './types';

const contact = (id: string, name: string, extra: Partial<ContactDoc> = {}): ContactDoc =>
  ({ id, eventId: 'e', name, phone: '+2557120000' + id.slice(1).padStart(2, '0'), group: 'friends', createdAt: '', ...extra });

// The same people as supabase/tests/thank_you.test.sql, so both sides agree.
const contacts = [
  contact('t1', 'Asha Mushi'), contact('t2', 'Baraka Kweka'), contact('t3', 'Chiku'), contact('t4', 'Daudi', { optedOut: true }),
  contact('t5', 'Eliya', { phone: '' }), contact('t6', 'Faraja'), contact('t7', 'Gift'),
];
const pledges = [{ id: 'tp1', contactId: 't1', amount: 100000 }, { id: 'tp3', contactId: 't3', amount: 50000 }] as PledgeDoc[];
const pay = (id: string, amount: number, status: PaymentDoc['status'], to: { pledgeId?: string; contactId?: string }) =>
  ({ id, eventId: 'e', amount, status, ...to }) as PaymentDoc;
const payments = [
  pay('p1', 60000, 'matched', { pledgeId: 'tp1' }), pay('p2', 20000, 'review', { contactId: 't2' }),
  pay('p4', 10000, 'matched', { contactId: 't4' }), pay('p5', 10000, 'matched', { contactId: 't5' }),
  pay('p7', 10000, 'unmatched', { contactId: 't7' }),
];
const cards = [{ id: 'C6', contactId: 't6', checkedIn: 2, headcount: 2 }] as CardDoc[];
const event = { id: 'e', name: 'Harusi ya Rehema', date: '2027-03-20' } as EventDoc;
const data = { event, contacts, pledges, payments, cards };

describe('thank-you recipients', () => {
  it('thanks people who paid, with a phone, not opted out', () => {
    const r = thankYouRecipients({ includePaid: true, includeGuests: false, body: 'Asante {name} kwa mchango wa {paid}.', channel: 'sms' }, data, () => '');
    expect(r.map((x) => x.contact.id)).toEqual(['t1', 't2']);
    expect(r[0].body).toBe('Asante Asha kwa mchango wa TZS 60,000. STOP kujiondoa');
  });

  it('adds guests who checked in', () => {
    const r = thankYouRecipients({ includePaid: true, includeGuests: true, body: 'x', channel: 'whatsapp' }, data, () => '');
    expect(r.map((x) => x.contact.id)).toEqual(['t1', 't2', 't6']);
    expect(r.find((x) => x.contact.id === 't6')?.came).toBe(true);
  });
});

describe('thank-you timing', () => {
  it('defaults to the day after the event, at the chosen hour in Tanzania', () => {
    expect(thankYouDay({}, '2027-03-31')).toBe('2027-04-01');
    expect(thankYouDay({ sendOn: '2027-03-25' }, '2027-03-20')).toBe('2027-03-25');
    expect(thankYouDay({}, '')).toBe('');
    expect(thankYouDue({ sendHour: 10 }, '2027-03-20')?.toISOString()).toBe('2027-03-21T07:00:00.000Z');
    expect(thankYouDue({ sendHour: 10 }, undefined)).toBeNull();
  });
});
