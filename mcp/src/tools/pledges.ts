import { z } from 'zod';
import { paidByPledge, pledgeStatus } from '../../../web/src/domain/money';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, isoDate, money, tool } from './types';

const STATUSES = ['pledged', 'part_paid', 'paid', 'overpaid'] as const;

export const pledgeTools = [
  tool({
    name: 'list_pledges',
    tier: 'committee',
    readOnly: true,
    description: 'Lists pledges with the contact, amount paid so far, balance and status (pledged, part_paid, paid, overpaid).',
    input: { eventId, status: z.enum(STATUSES).optional(), limit: z.number().int().min(1).max(2000).default(500) },
    run: async (ctx, { eventId, status, limit }) => {
      await loadEvent(ctx, eventId);
      const [pledges, payments, contacts] = await Promise.all([
        list(ctx, 'pledges', eventId), list(ctx, 'payments', eventId), list(ctx, 'contacts', eventId),
      ]);
      const paid = paidByPledge(payments);
      const names = new Map(contacts.map((c) => [c.id, c]));
      const rows = pledges
        .map((p) => {
          const got = paid.get(p.id) ?? 0;
          const c = names.get(p.contactId);
          return {
            id: p.id, contactId: p.contactId, name: c?.name ?? '', phone: c?.phone ?? '',
            amount: p.amount, paid: got, balance: Math.max(0, p.amount - got), status: pledgeStatus(p.amount, got),
            pledgedOn: p.pledgedOn, dueOn: p.dueOn,
          };
        })
        .filter((r) => !status || r.status === status)
        .sort((a, b) => b.balance - a.balance);
      return { total: rows.length, pledges: rows.slice(0, limit) };
    },
  }),

  tool({
    name: 'add_pledge',
    tier: 'committee',
    description: 'Records a pledge (ahadi) from a contact.',
    input: { eventId, contactId: z.string(), amount: money, dueOn: isoDate.optional() },
    run: async (ctx, { eventId, contactId, amount, dueOn }) => {
      await loadOpenEvent(ctx, eventId);
      const c = await loadInEvent(ctx, 'contacts', contactId, eventId);
      const p = await ctx.store.create('pledges', clean({
        eventId, contactId, amount, dueOn, pledgedOn: new Date().toISOString().slice(0, 10),
      }));
      await audit(ctx, eventId, 'add_pledge', `${c.name}: ${amount}`);
      return p;
    },
  }),

  tool({
    name: 'update_pledge',
    tier: 'committee',
    description: 'Changes a pledge\'s amount or due date.',
    input: { eventId, pledgeId: z.string(), amount: money.optional(), dueOn: isoDate.optional() },
    run: async (ctx, { eventId, pledgeId, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      await loadInEvent(ctx, 'pledges', pledgeId, eventId);
      const patch = clean(rest);
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('pledges', pledgeId, patch);
      await audit(ctx, eventId, 'edit_pledge', `${pledgeId}: ${JSON.stringify(patch)}`);
      return { ok: true };
    },
  }),

  tool({
    name: 'remove_pledge',
    tier: 'committee',
    destructive: true,
    description: 'Removes a pledge. Payments stay recorded.',
    input: { eventId, pledgeId: z.string() },
    run: async (ctx, { eventId, pledgeId }) => {
      await loadOpenEvent(ctx, eventId);
      const p = await loadInEvent(ctx, 'pledges', pledgeId, eventId);
      await ctx.store.remove('pledges', pledgeId);
      await audit(ctx, eventId, 'delete_pledge', `${p.contactId}: ${p.amount}`);
      return { ok: true };
    },
  }),
];
