import { z } from 'zod';
import { normalizePhone } from '../../../web/src/domain/phone';
import { BUDGET_CATEGORIES } from '../../../web/src/domain/types';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, isoDate, tool } from './types';

const amount = z.number().int().min(0).describe('TZS, whole shillings.');
const category = z.union([z.enum(BUDGET_CATEGORIES), z.string().min(2).max(40)])
  .describe(`One of ${BUDGET_CATEGORIES.join(', ')}, or the event's own item name.`);

/** Vendor and catering details, as on the web Budget page. */
const details = {
  vendorContact: z.string().optional().describe('Contact person at the vendor.'),
  vendorPhone: z.string().optional(),
  vendorWhatsapp: z.boolean().optional().describe('The vendor phone is on WhatsApp.'),
  vendorLocation: z.string().optional(),
  vendorEmail: z.string().email().optional(),
  vendorNotes: z.string().optional(),
  pricePerPlate: amount.optional().describe('Catering: price per guest. agreedAmount is then price × guests unless given.'),
  guests: z.number().int().min(0).optional().describe('Catering: number of guests (plates).'),
  headcountDueOn: isoDate.optional().describe('Catering: last day to give the final number.'),
  headcountConfirmed: z.boolean().optional(),
  includes: z.array(z.string()).optional().describe('What the price covers, e.g. food, staff, drinks, plates, tables, tent (venue: food, drinks, decoration, sound, tables, tent).'),
  tastingOn: isoDate.optional(),
};

const withPhone = <T extends { vendorPhone?: string }>(d: T): T => {
  if (!d.vendorPhone) return d;
  const p = normalizePhone(d.vendorPhone);
  if (!p) throw new ToolError(`Vendor phone ${d.vendorPhone} is not a valid number.`);
  return { ...d, vendorPhone: p };
};

export const budgetTools = [
  tool({
    name: 'list_budget',
    tier: 'committee',
    readOnly: true,
    description: 'Lists budget items (venue, catering, ...) with vendor details, agreed amount, paid so far (and how much the hosts paid directly) and balance, plus totals.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      await loadEvent(ctx, eventId);
      const items = (await list(ctx, 'budgetItems', eventId)).map((b) => ({ ...b, balance: b.agreedAmount - b.paidAmount }));
      const agreed = items.reduce((s, b) => s + b.agreedAmount, 0);
      const paid = items.reduce((s, b) => s + b.paidAmount, 0);
      const hostPaid = items.reduce((s, b) => s + (b.hostPaid ?? 0), 0);
      return { totals: { agreed, paid, paidByHosts: hostPaid, balance: agreed - paid }, items };
    },
  }),

  tool({
    name: 'add_budget_item',
    tier: 'committee',
    description: 'Adds a budget item, e.g. the venue or caterer, with the vendor, the agreed price and any deposit already paid. Record later payments with pay_vendor.',
    input: {
      eventId,
      category,
      description: z.string().min(1),
      vendor: z.string().optional(),
      agreedAmount: amount.optional().describe('Agreed price. Needed unless pricePerPlate and guests are given.'),
      paidAmount: amount.default(0),
      balanceDueOn: isoDate.optional(),
      ...details,
    },
    run: async (ctx, { eventId, agreedAmount, ...item }) => {
      await loadOpenEvent(ctx, eventId);
      const agreed = agreedAmount ?? (item.pricePerPlate && item.guests ? item.pricePerPlate * item.guests : undefined);
      if (agreed === undefined) throw new ToolError('Give agreedAmount, or pricePerPlate and guests.');
      const b = await ctx.store.create('budgetItems', clean(withPhone({ eventId, ...item, agreedAmount: agreed })));
      await audit(ctx, eventId, 'budget_item', `${b.category} ${b.agreedAmount}`);
      return b;
    },
  }),

  tool({
    name: 'update_budget_item',
    tier: 'committee',
    description: 'Changes a budget item, its vendor details or catering numbers. To record a payment to the vendor use pay_vendor (it keeps a history); paidAmount here only corrects the total.',
    input: {
      eventId,
      itemId: z.string(),
      category: category.optional(),
      description: z.string().optional(),
      vendor: z.string().optional(),
      agreedAmount: amount.optional(),
      paidAmount: amount.optional(),
      balanceDueOn: isoDate.optional(),
      ...details,
    },
    run: async (ctx, { eventId, itemId, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      const old = await loadInEvent(ctx, 'budgetItems', itemId, eventId);
      const patch = clean(withPhone(rest));
      // Catering: keep agreed = price per plate × guests when either changes and no price was given.
      if (patch.agreedAmount === undefined && (patch.pricePerPlate !== undefined || patch.guests !== undefined)) {
        const ppp = patch.pricePerPlate ?? old.pricePerPlate;
        const g = patch.guests ?? old.guests;
        if (ppp && g) patch.agreedAmount = ppp * g;
      }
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
