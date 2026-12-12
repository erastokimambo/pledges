import { describe, expect, it } from 'vitest';
import { eventTotals } from './money';

describe('host-paid budget lines', () => {
  it('keeps money the hosts paid out of cash in hand and counts it toward the budget', () => {
    const t = eventTotals([], [{ id: 'x', eventId: 'e', amount: 1000 } as never], [
      { id: 'b', eventId: 'e', category: 'venue', description: '', agreedAmount: 2000, paidAmount: 800, hostPaid: 500 } as never,
    ]);
    expect(t.spent).toBe(800);
    expect(t.hostPaid).toBe(500);
    expect(t.spentFromPledges).toBe(300);
    expect(t.gap).toBe(1000 + 500 - 2000);
  });
});

describe('money in that is not a pledge', () => {
  it('adds to cash in hand and to money vs budget', () => {
    const t = eventTotals([], [{ id: 'x', eventId: 'e', amount: 1000 } as never], [
      { id: 'b', eventId: 'e', category: 'venue', description: '', agreedAmount: 5000, paidAmount: 800, hostPaid: 300 } as never,
    ], [{ amount: 2000 }]);
    expect(t.otherIn).toBe(2000);
    expect(t.cash).toBe(1000 + 2000 - 500);
    expect(t.gap).toBe(1000 + 2000 + 300 - 5000);
  });
});
