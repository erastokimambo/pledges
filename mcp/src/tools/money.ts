import { z } from 'zod';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent } from '../context';
import { eventId, isoDate, money, tool } from './types';

const METHODS = ['mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'cash', 'other'] as const;
const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10); // Tanzania date

export const moneyTools = [
  tool({
    name: 'list_money_in',
    tier: 'committee',
    readOnly: true,
    description: 'Money received that is not a pledge (e.g. the hosts\' own contribution), with totals by source.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      await loadEvent(ctx, eventId);
      const rows = (await list(ctx, 'moneyIn', eventId)).sort((a, b) => b.receivedOn.localeCompare(a.receivedOn));
      const total = (s?: string) => rows.filter((r) => !s || r.source === s).reduce((n, r) => n + r.amount, 0);
      return { totals: { all: total(), hosts: total('hosts'), other: total('other') }, rows };
    },
  }),

  tool({
    name: 'record_money_in',
    tier: 'committee',
    description: 'Records money given to the event that is not a pledge, e.g. "the groom\'s family gave TZS 2,000,000". It counts in cash in hand.',
    input: {
      eventId,
      amount: money,
      source: z.enum(['hosts', 'other']).describe('hosts = groom, bride or their families.'),
      fromName: z.string().min(1),
      receivedOn: isoDate.optional(),
      method: z.enum(METHODS).default('cash'),
      reference: z.string().optional(),
      note: z.string().optional(),
    },
    run: async (ctx, { eventId, receivedOn, ...m }) => {
      await loadOpenEvent(ctx, eventId);
      const row = await ctx.store.create('moneyIn', clean({ eventId, ...m, receivedOn: receivedOn ?? today() }));
      await audit(ctx, eventId, 'money_in', `${row.fromName} ${row.amount}`);
      return row;
    },
  }),

  tool({
    name: 'remove_money_in',
    tier: 'committee',
    destructive: true,
    description: 'Deletes a money-in record entered by mistake.',
    input: { eventId, id: z.string() },
    run: async (ctx, { eventId, id }) => {
      await loadOpenEvent(ctx, eventId);
      const r = await loadInEvent(ctx, 'moneyIn', id, eventId);
      await ctx.store.remove('moneyIn', id);
      await audit(ctx, eventId, 'delete_money_in', `${r.fromName} ${r.amount}`);
      return { ok: true };
    },
  }),

  tool({
    name: 'list_vendor_payments',
    tier: 'committee',
    readOnly: true,
    description: 'Payments made to vendors (one budget line, or all), newest first.',
    input: { eventId, itemId: z.string().optional().describe('Budget item id; leave out for all.') },
    run: async (ctx, { eventId, itemId }) => {
      await loadEvent(ctx, eventId);
      return (await list(ctx, 'vendorPayments', eventId))
        .filter((v) => !itemId || v.budgetItemId === itemId)
        .sort((a, b) => b.paidOn.localeCompare(a.paidOn));
    },
  }),

  tool({
    name: 'pay_vendor',
    tier: 'committee',
    description: 'Records a payment to a vendor on a budget line (deposit or balance) and raises what is paid on that line. source "hosts" = the hosts paid the vendor directly.',
    input: {
      eventId,
      itemId: z.string().describe('Budget item id (from list_budget).'),
      amount: money,
      source: z.enum(['pledges', 'hosts']).default('pledges'),
      paidOn: isoDate.optional(),
      method: z.enum(METHODS).default('cash'),
      reference: z.string().optional(),
      note: z.string().optional(),
    },
    run: async (ctx, { eventId, itemId, amount, source, paidOn, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      const item = await loadInEvent(ctx, 'budgetItems', itemId, eventId);
      const row = await ctx.store.create('vendorPayments', clean({ eventId, budgetItemId: itemId, amount, source, paidOn: paidOn ?? today(), ...rest }));
      const paidAmount = item.paidAmount + amount;
      const hostPaid = Math.min(paidAmount, (item.hostPaid ?? 0) + (source === 'hosts' ? amount : 0));
      await ctx.store.update('budgetItems', itemId, { paidAmount, hostPaid });
      await audit(ctx, eventId, 'pay_vendor', `${item.category} ${amount}`);
      return { payment: row, line: { agreed: item.agreedAmount, paid: paidAmount, balance: item.agreedAmount - paidAmount, hostPaid } };
    },
  }),
];
