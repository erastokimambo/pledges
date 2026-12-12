import { z } from 'zod';
import { usageByKind } from '../../../web/src/domain/billing';
import { cleanReference, limitsFor, planOf, validReference, type PlanLimits } from '../../../web/src/domain/plans';
import type { PaymentMethod, PlanId } from '../../../web/src/domain/types';
import { audit, list, loadEvent, loadOpenEvent, requireSuperAdmin, ToolError, type Ctx } from '../context';
import { eventId, tool } from './types';

/** The parts of the saved site pricing (settings "pricing", edited on the Super admin page) the tools need. */
interface Pricing {
  plans?: { id: string; price: number; limits?: Partial<PlanLimits> }[];
  smsBundles?: { sms: number; price: number }[];
  whatsappRate?: number;
  payTo?: { method: PaymentMethod; number: string; name: string }[];
}
const DEFAULT_PRICES: Record<PlanId, number> = { free: 0, event: 300_000, plus: 600_000 };

async function pricing(ctx: Ctx): Promise<Pricing> {
  try { return (await ctx.store.getSetting?.<Pricing>('pricing')) ?? {}; } catch { return {}; }
}
const priceOf = (p: Pricing, plan: PlanId) => p.plans?.find((x) => x.id === plan)?.price ?? DEFAULT_PRICES[plan];

export const billingTools = [
  tool({
    name: 'get_billing',
    tier: 'committee',
    readOnly: true,
    description: 'Billing for an event: plan and what it allows, SMS/WhatsApp credits left, use by kind of message, orders (upgrades, SMS bundles) and where to pay (Lipa number).',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      const ev = await loadEvent(ctx, eventId);
      const [p, messages, contacts, members] = await Promise.all([
        pricing(ctx), list(ctx, 'messages', eventId), list(ctx, 'contacts', eventId), list(ctx, 'members', eventId),
      ]);
      const plan = planOf(ev);
      let orders: unknown[] = [];
      try { orders = (await list(ctx, 'orders', eventId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); } catch { /* older backends */ }
      const bundle = p.smsBundles?.[0];
      return {
        plan, planPrice: priceOf(p, plan),
        limits: limitsFor(plan, p.plans?.find((x) => x.id === plan)?.limits),
        used: { contributors: contacts.length, committee: Math.max(0, members.length - 1) },
        credits: { sms: ev.smsCredits, whatsapp: ev.whatsappCredits },
        ratesTzs: { sms: bundle ? Math.round(bundle.price / bundle.sms) : 35, whatsapp: p.whatsappRate ?? 50 },
        smsBundles: p.smsBundles ?? [],
        usage: usageByKind(messages),
        orders,
        payTo: p.payTo ?? [],
        upgrades: (['event', 'plus'] as PlanId[]).filter((x) => priceOf(p, x) > priceOf(p, plan)).map((x) => ({ plan: x, costTzs: priceOf(p, x) - priceOf(p, plan) })),
      };
    },
  }),

  tool({
    name: 'request_order',
    tier: 'committee',
    description: 'After paying to the Lipa number (see get_billing), records the payment so a super admin can confirm it: a plan upgrade, an SMS bundle, or a card design (our designer makes the invitation card; say what it should look like in brief). Needs the transaction reference from the payment SMS.',
    input: {
      eventId,
      kind: z.enum(['plan', 'sms', 'design']),
      plan: z.enum(['event', 'plus']).optional(),
      sms: z.number().int().positive().optional().describe('SMS in the bundle bought (one of get_billing smsBundles).'),
      method: z.enum(['mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'cash', 'other']),
      payerPhone: z.string().min(9),
      reference: z.string().min(6).describe('Transaction id from the payment SMS.'),
      brief: z.string().max(2000).optional().describe('Card design only: colours, style, wording, language.'),
    },
    run: async (ctx, { eventId, ...o }) => {
      await loadOpenEvent(ctx, eventId);
      if (!ctx.store.requestOrder) throw new ToolError('Orders need the live database.');
      if (o.kind === 'plan' && !o.plan) throw new ToolError('Say which plan: event or plus.');
      if (o.kind === 'sms' && !o.sms) throw new ToolError('Say how many SMS the bundle has.');
      if (o.kind === 'design' && !o.brief?.trim()) throw new ToolError('Say what the card should look like (brief).');
      if (!validReference(o.reference)) throw new ToolError('That does not look like a transaction reference. Copy it from the payment SMS.');
      const order = await ctx.store.requestOrder({ eventId, ...o, reference: cleanReference(o.reference) });
      await audit(ctx, eventId, 'order', `${o.kind} ${o.plan ?? o.sms ?? ''} ${order.reference}`);
      return order;
    },
  }),

  tool({
    name: 'admin_list_orders',
    tier: 'admin',
    readOnly: true,
    description: 'Super admin: payments customers recorded for upgrades and SMS bundles, newest first. Check each against the Lipa account before confirming.',
    input: { onlyPending: z.boolean().default(true) },
    run: async (ctx, { onlyPending }) => {
      requireSuperAdmin(ctx);
      if (!ctx.store.listOrders) throw new ToolError('Orders need the live database.');
      return ctx.store.listOrders(onlyPending);
    },
  }),

  tool({
    name: 'admin_decide_order',
    tier: 'admin',
    description: 'Super admin: confirm a payment arrived (paid: upgrades the plan or adds the SMS) or reject it. Only after checking the money is in the account.',
    input: { orderId: z.string(), decision: z.enum(['paid', 'rejected']), note: z.string().optional() },
    run: async (ctx, { orderId, decision, note }) => {
      requireSuperAdmin(ctx);
      if (!ctx.store.decideOrder) throw new ToolError('Orders need the live database.');
      await ctx.store.decideOrder(orderId, decision, note);
      return { ok: true, orderId, decision };
    },
  }),

  tool({
    name: 'admin_set_plan',
    tier: 'admin',
    description: 'Super admin: puts an event on a plan by hand (e.g. a gift or a correction), with a note for the audit log.',
    input: { eventId, plan: z.enum(['free', 'event', 'plus']), note: z.string().optional() },
    run: async (ctx, { eventId, plan, note }) => {
      requireSuperAdmin(ctx);
      if (!ctx.store.setEventPlan) throw new ToolError('Plans need the live database.');
      await loadEvent(ctx, eventId);
      await ctx.store.setEventPlan(eventId, plan);
      await audit(ctx, eventId, 'admin_set_plan', `${plan}${note ? ` (${note})` : ''}`);
      return { ok: true, plan };
    },
  }),
];
