import type { PledgeDoc, PaymentDoc, BudgetItemDoc } from './types';

export const tzs = (n: number) => 'TZS ' + Math.round(n).toLocaleString('en-US');

/** Whole shillings from whatever was typed or pasted: "TZS 1,500", "1 500", "Tsh 1500/=" → 1500. Empty → null. */
export function parseMoney(raw: string): number | null {
  const s = String(raw ?? '').replace(/\/=\s*$/, '').replace(/[^\d.]/g, '');
  if (!s) return null;
  const n = Math.round(Number(s.split('.').slice(0, 2).join('.')));
  return Number.isFinite(n) ? n : null;
}

/** Thousands commas for an amount box while typing: "1500000" → "1,500,000". */
export const groupDigits = (n: number | null | undefined) => (n == null ? '' : Math.round(n).toLocaleString('en-US'));

export type PledgeStatus = 'pledged' | 'part_paid' | 'paid' | 'overpaid';

export function pledgeStatus(amount: number, paid: number): PledgeStatus {
  if (paid <= 0) return 'pledged';
  if (paid < amount) return 'part_paid';
  if (paid === amount) return 'paid';
  return 'overpaid';
}

export function paidByPledge(payments: PaymentDoc[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of payments) if (p.pledgeId && p.status !== 'unmatched') m.set(p.pledgeId, (m.get(p.pledgeId) ?? 0) + p.amount);
  return m;
}

export interface Totals {
  pledged: number;
  collected: number;
  outstanding: number;
  unallocated: number;
  budget: number;
  spent: number;
  /** Paid to vendors by the hosts themselves, not from pledges. */
  hostPaid: number;
  /** Money given that isn't a pledge (hosts' lump sums, other gifts). */
  otherIn: number;
  /** Collected + other money in - paid to vendors out of that money. */
  cash: number;
  /** Paid to vendors out of pledge money (what leaves the collected cash). */
  spentFromPledges: number;
  budgetBalance: number;
  gap: number; // collected + otherIn + hostPaid - budget
}

export function eventTotals(pledges: PledgeDoc[], payments: PaymentDoc[], budget: BudgetItemDoc[], moneyIn: { amount: number }[] = []): Totals {
  const otherIn = moneyIn.reduce((s, m) => s + m.amount, 0);
  const pledged = pledges.reduce((s, p) => s + p.amount, 0);
  const collected = payments.reduce((s, p) => s + p.amount, 0);
  const allocated = payments.filter((p) => p.pledgeId).reduce((s, p) => s + p.amount, 0);
  const byPledge = paidByPledge(payments);
  const outstanding = pledges.reduce((s, p) => s + Math.max(0, p.amount - (byPledge.get(p.id) ?? 0)), 0);
  const budgetTotal = budget.reduce((s, b) => s + b.agreedAmount, 0);
  const spent = budget.reduce((s, b) => s + b.paidAmount, 0);
  const hostPaid = budget.reduce((s, b) => s + Math.min(b.paidAmount, b.hostPaid ?? 0), 0);
  return {
    pledged,
    collected,
    outstanding,
    unallocated: collected - allocated,
    budget: budgetTotal,
    spent,
    hostPaid,
    spentFromPledges: spent - hostPaid,
    otherIn,
    cash: collected + otherIn - (spent - hostPaid),
    budgetBalance: budgetTotal - spent,
    gap: collected + otherIn + hostPaid - budgetTotal,
  };
}
