import { describe, expect, it } from 'vitest';
import { daysUntil, planReport } from './plan';
import type { BudgetItemDoc } from './types';

const now = new Date('2026-12-12T10:00:00');
const item = (o: Partial<BudgetItemDoc>) => ({ id: Math.random().toString(), eventId: 'e', category: 'venue', description: '', agreedAmount: 1000, paidAmount: 0, createdAt: '', ...o }) as BudgetItemDoc;

describe('event plan report', () => {
  it('counts days to the event', () => {
    expect(daysUntil('2026-12-12', now)).toBe(0);
    expect(daysUntil('2026-12-25', now)).toBe(13);
    expect(daysUntil('2026-12-10', now)).toBe(-2);
  });
  it('flags overdue and soon-due vendor balances, missing essentials and a shortfall', () => {
    const r = planReport({
      eventDate: '2027-01-20', pledges: [], paidByPledge: new Map(), collected: 500, spent: 400, cards: [], meetings: [],
      budget: [
        item({ category: 'venue', paidAmount: 400, balanceDueOn: '2026-12-01', vendor: 'Hall', vendorPhone: '+255700000001' }),
        item({ category: 'catering', paidAmount: 1000, vendor: 'Food' }),
        item({ category: 'mc', balanceDueOn: '2026-12-20', vendor: 'MC', vendorPhone: '+255700000002' }),
      ],
    }, now);
    expect(r.daysLeft).toBe(39);
    expect(r.arrangements.map((a) => a.state)).toEqual(['overdue', 'unpaid', 'paid']);
    expect(r.arrangements[0].risk).toBe('high');
    const keys = r.issues.map((i) => i.key);
    expect(keys).toContain('overdueVendor');
    expect(keys).toContain('dueSoonVendor');
    expect(keys).toContain('shortfall');
    expect(r.issues.filter((i) => i.key === 'notBooked').map((i) => i.vars!.what)).toEqual(['decoration', 'sound', 'photography']);
    expect(r.issues[0].risk).toBe('high');
    expect(r.essentials).toEqual({ booked: 3, total: 6 });
  });
  it('treats a venue package with food as catering booked, and asks for the headcount in time', () => {
    const r = planReport({
      eventDate: '2026-12-20', pledges: [], paidByPledge: new Map(), collected: 0, spent: 0, cards: [], meetings: [],
      budget: [item({ category: 'venue', includes: ['food', 'sound'], vendor: 'Hall', headcountDueOn: '2026-12-13' })],
    }, now);
    const notBooked = r.issues.filter((i) => i.key === 'notBooked').map((i) => i.vars!.what);
    expect(notBooked).not.toContain('catering');
    expect(notBooked).not.toContain('sound');
    expect(r.issues.find((i) => i.key === 'headcountDue')?.risk).toBe('high');
  });
});
