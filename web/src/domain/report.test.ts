import { describe, expect, it } from 'vitest';
import { buildReport, weekOf } from './report';
import type { ContactDoc, PaymentDoc, PledgeDoc } from './types';

const c = (id: string, group: ContactDoc['group']) => ({ id, eventId: 'e', name: id, phone: '+255700000000', group, createdAt: '' }) as ContactDoc;
const pl = (id: string, contactId: string, amount: number) => ({ id, eventId: 'e', contactId, amount, createdAt: '' }) as PledgeDoc;
const pay = (pledgeId: string, amount: number, receivedAt: string) => ({ id: pledgeId + amount, eventId: 'e', pledgeId, amount, receivedAt, status: 'matched', method: 'cash', createdAt: '' }) as unknown as PaymentDoc;

describe('report', () => {
  it('starts weeks on Monday', () => {
    expect(weekOf('2026-12-12T10:00:00')).toBe('2026-12-07'); // a Saturday
    expect(weekOf('2026-12-07T08:00:00')).toBe('2026-12-07');
  });
  it('adds up statuses, groups, balances and weeks', () => {
    const contacts = new Map([['a', c('a', 'family')], ['b', c('b', 'friends')], ['d', c('d', 'family')]]);
    const r = buildReport({
      pledges: [pl('p1', 'a', 100), pl('p2', 'b', 200), pl('p3', 'd', 50)],
      payments: [pay('p1', 100, '2026-12-08T10:00:00'), pay('p2', 50, '2026-12-01T10:00:00')],
      contactById: contacts, budget: [], cards: [],
    }, 3, new Date('2026-12-12T10:00:00'));
    expect(r.status.paid).toEqual({ count: 1, pledged: 100, paid: 100, balance: 0 });
    expect(r.status.part_paid.balance).toBe(150);
    expect(r.status.pledged.count).toBe(1);
    expect(r.groups[0]).toMatchObject({ group: 'friends', pledged: 200, paid: 50 });
    expect(r.balances.map((b) => b.pledge.id)).toEqual(['p2', 'p3']);
    expect(r.perWeek).toEqual([{ week: '2026-11-23', amount: 0 }, { week: '2026-11-30', amount: 50 }, { week: '2026-12-07', amount: 100 }]);
  });
});
