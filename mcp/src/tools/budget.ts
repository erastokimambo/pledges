import { z } from 'zod';
import { BUDGET_CATEGORIES } from '../../../web/src/domain/types';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, isoDate, tool } from './types';

const amount = z.number().int().min(0).describe('TZS, whole shillings.');

export const budgetTools = [
  tool({
    name: 'list_budget',
    tier: 'committee',
    readOnly: true,
    description: 'Lists budget items (venue, catering, ...) with agreed amount, paid so far and balance, plus totals.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      await loadEvent(ctx, eventId);
      const items = (await list(ctx, 'budgetItems', eventId)).map((b) => ({ ...b, balance: b.agreedAmount - b.paidAmount }));
      const agreed = items.reduce((s, b) => s + b.agreedAmount, 0);
      const paid = items.reduce((s, b) => s + b.paidAmount, 0);
      return { totals: { agreed, paid, balance: agreed - paid }, items };
    },
  }),

  tool({
    name: 'add_budget_item',
    tier: 'committee',
    description: 'Adds a budget item, e.g. the venue or caterer, with the agreed price and any deposit paid.',
    input: {
      eventId,
      category: z.enum(BUDGET_CATEGORIES),
      description: z.string().min(1),
      vendor: z.string().optional(),
      agreedAmount: amount,
      paidAmount: amount.default(0),
      balanceDueOn: isoDate.optional(),
    },
    run: async (ctx, { eventId, ...item }) => {
      await loadOpenEvent(ctx, eventId);
      const b = await ctx.store.create('budgetItems', clean({ eventId, ...item }));
      await audit(ctx, eventId, 'budget_item', `${b.category} ${b.agreedAmount}`);
      return b;
    },
  }),

  tool({
    name: 'update_budget_item',
    tier: 'committee',
    description: 'Changes a budget item. To record a further payment to a vendor, set paidAmount to the new total paid.',
    input: {
      eventId,
      itemId: z.string(),
      category: z.enum(BUDGET_CATEGORIES).optional(),
      description: z.string().optional(),
      vendor: z.string().optional(),
      agreedAmount: amount.optional(),
      paidAmount: amount.optional(),
      balanceDueOn: isoDate.optional(),
    },
    run: async (ctx, { eventId, itemId, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      await loadInEvent(ctx, 'budgetItems', itemId, eventId);
      const patch = clean(rest);
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('budgetItems', itemId, patch);
      await audit(ctx, eventId, 'budget_item', `${itemId}: ${Object.keys(patch).join(', ')}`);
      return { ok: true };
    },
  }),

  tool({
    name: 'remove_budget_item',
    tier: 'committee',
    destructive: true,
    description: 'Removes a budget item.',
    input: { eventId, itemId: z.string() },
    run: async (ctx, { eventId, itemId }) => {
      await loadOpenEvent(ctx, eventId);
      const b = await loadInEvent(ctx, 'budgetItems', itemId, eventId);
      await ctx.store.remove('budgetItems', itemId);
      await audit(ctx, eventId, 'delete_budget_item', `${b.category} ${b.description}`);
      return { ok: true };
    },
  }),
];
