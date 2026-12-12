import { z } from 'zod';
import { memberId } from '../../../web/src/data/repo';
import { eventTotals } from '../../../web/src/domain/money';
import { audit, clean, isMember, list, loadEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, isoDate, tool } from './types';

const EVENT_TYPES = ['wedding', 'sendoff', 'kitchen_party', 'graduation', 'other'] as const;

export const eventTools = [
  tool({
    name: 'whoami',
    tier: 'committee',
    readOnly: true,
    description: 'Shows who you are signed in as and whether you have super admin tools.',
    input: {},
    run: async (ctx) => ({ ...ctx.user, tools: ctx.user.superAdmin ? 'committee + admin' : 'committee' }),
  }),

  tool({
    name: 'list_events',
    tier: 'committee',
    readOnly: true,
    description: 'Lists the events you are on the committee of, with status and message credits.',
    input: {},
    run: async (ctx) => {
      const events = (await list(ctx, 'events', null)).filter((e) => isMember(ctx, e));
      return events.map((e) => ({
        id: e.id, name: e.name, type: e.type, date: e.date, venue: e.venue, status: e.status,
        smsCredits: e.smsCredits, whatsappCredits: e.whatsappCredits, owner: e.ownerId === ctx.user.uid,
      }));
    },
  }),

  tool({
    name: 'get_event',
    tier: 'committee',
    readOnly: true,
    description: 'One event with its money totals (pledged, collected, outstanding, budget) and counts.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      const ev = await loadEvent(ctx, eventId);
      const [contacts, pledges, payments, budget, cards] = await Promise.all([
        list(ctx, 'contacts', eventId), list(ctx, 'pledges', eventId), list(ctx, 'payments', eventId),
        list(ctx, 'budgetItems', eventId), list(ctx, 'cards', eventId),
      ]);
      return {
        event: ev,
        totals: eventTotals(pledges, payments, budget),
        counts: {
          contacts: contacts.length, pledges: pledges.length, payments: payments.length,
          paymentsToReview: payments.filter((p) => p.status !== 'matched').length,
          budgetItems: budget.length, cards: cards.length, seats: cards.reduce((s, c) => s + c.headcount, 0),
        },
      };
    },
  }),

  tool({
    name: 'create_event',
    tier: 'committee',
    description: 'Creates a new event with you as its owner. Your account must be confirmed (verified email or phone).',
    input: {
      name: z.string().min(2),
      type: z.enum(EVENT_TYPES),
      date: isoDate.describe('Event date, YYYY-MM-DD.'),
      venue: z.string().default(''),
      yourName: z.string().optional().describe('Your name as shown on the committee list.'),
    },
    run: async (ctx, a) => {
      if (!ctx.user.verified) throw new ToolError('Confirm your account first (verify your email), then try again.');
      const ev = await ctx.store.create('events', {
        name: a.name, type: a.type, date: a.date, venue: a.venue,
        ownerId: ctx.user.uid, memberIds: [ctx.user.uid], status: 'active', smsCredits: 0, whatsappCredits: 0,
      });
      await ctx.store.create('members', {
        // Same key as the web app: email, or the phone number for phone-only accounts.
        id: memberId(ev.id, ctx.user.email || ctx.user.phone), eventId: ev.id, userId: ctx.user.uid, email: ctx.user.email,
        name: a.yourName ?? ctx.user.name, role: 'owner',
      });
      await audit(ctx, ev.id, 'create_event', ev.name);
      return ev;
    },
  }),

  tool({
    name: 'update_event',
    tier: 'committee',
    description: 'Changes an event\'s name, type, date, venue, theme (colours, dress code) or video-call links for meetings. A theme or video settings given here replace the old ones. (Status, plan and credits are admin only.)',
    input: {
      eventId,
      name: z.string().min(2).optional(),
      type: z.enum(EVENT_TYPES).optional(),
      date: isoDate.optional(),
      venue: z.string().optional(),
      theme: z.object({
        name: z.string().optional().describe('e.g. "Royal garden".'),
        colors: z.array(z.object({ name: z.string(), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).max(8).optional(),
        dressCode: z.string().optional().describe('e.g. "Men: black suit, gold tie. Ladies: emerald kitenge."'),
        notes: z.string().optional(),
      }).optional(),
      videoSettings: z.object({
        provider: z.enum(['none', 'meet', 'zoom']).optional(),
        zoomLink: z.string().url().optional(),
        meetLink: z.string().url().optional(),
      }).optional(),
    },
    run: async (ctx, { eventId, ...patch }) => {
      await loadOpenEvent(ctx, eventId);
      const p = clean(patch);
      if (!Object.keys(p).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('events', eventId, p);
      await audit(ctx, eventId, 'update_event', Object.keys(p).join(', '));
      return { ok: true, changed: Object.keys(p) };
    },
  }),
];
