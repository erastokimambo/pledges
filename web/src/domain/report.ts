// The numbers behind the Reports page, with no UI in them: where the pledges stand, money in by week,
// giving by group, the biggest balances, budget by category and the guest count.

import { paidByPledge, pledgeStatus, type PledgeStatus } from './money';
import type { BudgetItemDoc, CardDoc, ContactDoc, PaymentDoc, PledgeDoc } from './types';

export interface StatusLine { count: number; pledged: number; paid: number; balance: number }
export interface WeekLine { week: string; amount: number }
export interface GroupLine { group: string; people: number; pledged: number; paid: number }
export interface BalanceLine { pledge: PledgeDoc; contact?: ContactDoc; paid: number; balance: number }
export interface BudgetLine { category: string; agreed: number; paid: number }

/** Monday of the week a moment falls in, as YYYY-MM-DD in local time. */
export function weekOf(iso: string): string {
  const d = new Date(iso);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildReport(input: {
  pledges: PledgeDoc[]; payments: PaymentDoc[]; contactById: Map<string, ContactDoc>; budget: BudgetItemDoc[]; cards: CardDoc[];
}, weeks = 12, now = new Date()) {
  const { pledges, payments, contactById, budget, cards } = input;
  const paid = paidByPledge(payments);

  const status: Record<PledgeStatus, StatusLine> = {
    paid: { count: 0, pledged: 0, paid: 0, balance: 0 }, part_paid: { count: 0, pledged: 0, paid: 0, balance: 0 },
    pledged: { count: 0, pledged: 0, paid: 0, balance: 0 }, overpaid: { count: 0, pledged: 0, paid: 0, balance: 0 },
  };
  const groups = new Map<string, GroupLine>();
  const balances: BalanceLine[] = [];
  for (const p of pledges) {
    const got = paid.get(p.id) ?? 0;
    const s = status[pledgeStatus(p.amount, got)];
    const balance = Math.max(0, p.amount - got);
    s.count++; s.pledged += p.amount; s.paid += got; s.balance += balance;
    const contact = contactById.get(p.contactId);
    const g = contact?.group ?? 'other';
    const line = groups.get(g) ?? { group: g, people: 0, pledged: 0, paid: 0 };
    line.people++; line.pledged += p.amount; line.paid += Math.min(got, p.amount);
    groups.set(g, line);
    if (balance > 0) balances.push({ pledge: p, contact, paid: got, balance });
  }
  balances.sort((a, b) => b.balance - a.balance);

  // Money in per week for the last `weeks` weeks (oldest first), counting every payment that came in.
  const byWeek = new Map<string, number>();
  for (const p of payments) byWeek.set(weekOf(p.receivedAt), (byWeek.get(weekOf(p.receivedAt)) ?? 0) + p.amount);
  const lastWeek = weekOf(now.toISOString());
  const perWeek: WeekLine[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(`${lastWeek}T12:00:00`); d.setDate(d.getDate() - 7 * i);
    const w = weekOf(d.toISOString());
    perWeek.push({ week: w, amount: byWeek.get(w) ?? 0 });
  }

  const cats = new Map<string, BudgetLine>();
  for (const b of budget) {
    const c = cats.get(b.category) ?? { category: b.category, agreed: 0, paid: 0 };
    c.agreed += b.agreedAmount; c.paid += b.paidAmount; cats.set(b.category, c);
  }

  const guests = {
    cards: cards.length,
    people: cards.reduce((s, c) => s + (c.headcount ?? 0), 0),
    yes: cards.filter((c) => c.rsvp === 'yes').length,
    no: cards.filter((c) => c.rsvp === 'no').length,
    pending: cards.filter((c) => !c.rsvp || c.rsvp === 'pending').length,
    checkedIn: cards.reduce((s, c) => s + (c.checkedIn ?? 0), 0),
  };

  return {
    status,
    perWeek,
    groups: [...groups.values()].sort((a, b) => b.pledged - a.pledged),
    balances,
    budget: [...cats.values()].sort((a, b) => b.agreed - a.agreed),
    guests,
    people: pledges.length,
  };
}
