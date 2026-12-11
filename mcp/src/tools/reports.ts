import { z } from 'zod';
import { eventTotals, paidByPledge, pledgeStatus } from '../../../web/src/domain/money';
import { list, loadEvent } from '../context';
import { eventId, tool } from './types';

export const reportTools = [
  tool({
    name: 'event_report',
    tier: 'committee',
    readOnly: true,
    description: 'Money summary for an event: pledged, collected, outstanding, budget and gap, pledges by status, top balances, payments to review and RSVPs.',
    input: { eventId, top: z.number().int().min(0).max(100).default(10) },
    run: async (ctx, { eventId, top }) => {
      const ev = await loadEvent(ctx, eventId);
      const [contacts, pledges, payments, budget, cards] = await Promise.all([
        list(ctx, 'contacts', eventId), list(ctx, 'pledges', eventId), list(ctx, 'payments', eventId),
        list(ctx, 'budgetItems', eventId), list(ctx, 'cards', eventId),
      ]);
      const paid = paidByPledge(payments);
      const names = new Map(contacts.map((c) => [c.id, c.name]));
      const byStatus = { pledged: 0, part_paid: 0, paid: 0, overpaid: 0 };
      for (const p of pledges) byStatus[pledgeStatus(p.amount, paid.get(p.id) ?? 0)]++;
      const balances = pledges
        .map((p) => ({ name: names.get(p.contactId) ?? '', pledged: p.amount, paid: paid.get(p.id) ?? 0, balance: p.amount - (paid.get(p.id) ?? 0) }))
        .filter((r) => r.balance > 0)
        .sort((a, b) => b.balance - a.balance)
        .slice(0, top);
      return {
        event: { id: ev.id, name: ev.name, date: ev.date, status: ev.status },
        totals: eventTotals(pledges, payments, budget),
        pledgesByStatus: byStatus,
        topBalances: balances,
        paymentsToReview: payments.filter((p) => p.status !== 'matched').length,
        guests: { cards: cards.length, seats: cards.reduce((s, c) => s + c.headcount, 0), rsvpYes: cards.filter((c) => c.rsvp === 'yes').length, checkedIn: cards.reduce((s, c) => s + c.checkedIn, 0) },
      };
    },
  }),

  tool({
    name: 'audit_log',
    tier: 'committee',
    readOnly: true,
    description: 'Who did what in an event, newest first.',
    input: { eventId, limit: z.number().int().min(1).max(1000).default(50) },
    run: async (ctx, { eventId, limit }) => {
      await loadEvent(ctx, eventId);
      return (await list(ctx, 'audit', eventId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
  }),
];
