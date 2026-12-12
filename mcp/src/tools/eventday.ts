import { z } from 'zod';
import { newOpId, parseCardCode } from '../../../web/src/domain/checkin';
import { TEMPLATES } from '../../../web/src/domain/messages';
import { thankYouDue } from '../../../web/src/domain/thankYou';
import { audit, clean, list, loadEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, isoDate, tool } from './types';

export const eventDayTools = [
  tool({
    name: 'checkin_summary',
    tier: 'committee',
    readOnly: true,
    description: 'Venue check-in (Mapokezi) so far: guests and people arrived against cards issued, by side, and who has not come yet.',
    input: { eventId, listMissing: z.boolean().default(false) },
    run: async (ctx, { eventId, listMissing }) => {
      await loadEvent(ctx, eventId);
      const cards = await list(ctx, 'cards', eventId);
      const sum = (f: (c: (typeof cards)[number]) => number, rows = cards) => rows.reduce((s, c) => s + f(c), 0);
      const bySide = (side: 'ours' | 'in_laws') => {
        const rows = cards.filter((c) => (c.side ?? 'ours') === side);
        return { cards: rows.length, seats: sum((c) => c.headcount, rows), arrived: sum((c) => c.checkedIn, rows) };
      };
      return {
        cards: cards.length,
        seats: sum((c) => c.headcount),
        peopleArrived: sum((c) => c.checkedIn),
        cardsArrived: cards.filter((c) => c.checkedIn > 0).length,
        ours: bySide('ours'),
        inLaws: bySide('in_laws'),
        notYet: listMissing ? cards.filter((c) => !c.checkedIn).map((c) => ({ code: c.code, guest: c.guestName, headcount: c.headcount, rsvp: c.rsvp ?? 'pending' })) : undefined,
      };
    },
  }),

  tool({
    name: 'check_in_guest',
    tier: 'committee',
    description: 'Checks a guest in at the venue by card code (or the card link). "over" means more people than the card allows.',
    input: { eventId, code: z.string().min(4).describe('Card code, or the guest card link.'), people: z.number().int().min(1).max(50).default(1) },
    run: async (ctx, { eventId, code, people }) => {
      await loadOpenEvent(ctx, eventId);
      if (!ctx.store.checkIn) throw new ToolError('Check-in needs the live database.');
      const c = parseCardCode(code) ?? code.trim();
      const card = (await list(ctx, 'cards', eventId)).find((x) => x.code === c);
      if (!card) throw new ToolError(`No card ${c} in this event.`);
      const r = await ctx.store.checkIn({ id: newOpId(), code: c, people, at: new Date().toISOString() });
      return r;
    },
  }),

  tool({
    name: 'get_thank_yous',
    tier: 'committee',
    readOnly: true,
    description: 'The automatic thank-you plan (Shukrani): on or off, channel, when it sends, who is included, the message, and how many went out.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      const ev = await loadEvent(ctx, eventId);
      const plan = (await list(ctx, 'thankYouPlans', eventId))[0];
      if (!plan) return { set: false, hint: 'Not set up yet. Use set_thank_yous to turn it on.' };
      return { set: true, ...plan, sendsAt: thankYouDue(plan, ev.date)?.toISOString() ?? null };
    },
  }),

  tool({
    name: 'set_thank_yous',
    tier: 'committee',
    description: 'Sets up or changes automatic thank-yous. Placeholders in body: {name}, {paid}, {event}. Each person is thanked once; each message costs credits.',
    input: {
      eventId,
      enabled: z.boolean().optional(),
      channel: z.enum(['sms', 'whatsapp']).optional(),
      sendOn: isoDate.nullable().optional().describe('Day to send; null = the day after the event.'),
      sendHour: z.number().int().min(0).max(23).optional().describe('Hour, Tanzania time.'),
      includePaid: z.boolean().optional().describe('Thank contributors who paid.'),
      includeGuests: z.boolean().optional().describe('Also thank guests who checked in.'),
      body: z.string().min(5).optional(),
      language: z.enum(['sw', 'en']).default('sw').describe('Template language when setting up without a body.'),
    },
    run: async (ctx, { eventId, language, sendOn, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      const plan = (await list(ctx, 'thankYouPlans', eventId))[0];
      const patch = clean({ ...rest, sendOn: sendOn === null ? (null as unknown as string) : sendOn });
      if (!plan) {
        const row = await ctx.store.create('thankYouPlans', {
          id: eventId, eventId, enabled: true, channel: 'sms', sendHour: 10, includePaid: true, includeGuests: false,
          body: TEMPLATES.thank_you[language], status: 'waiting', queued: 0, ...patch,
        });
        await audit(ctx, eventId, 'thank_yous', 'set up');
        return row;
      }
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('thankYouPlans', plan.id, { ...patch, status: plan.status === 'done' ? 'done' : 'waiting' });
      await audit(ctx, eventId, 'thank_yous', Object.keys(patch).join(', '));
      return { ok: true, changed: Object.keys(patch) };
    },
  }),

  tool({
    name: 'send_thank_yous_now',
    tier: 'committee',
    description: 'Queues the thank-yous now instead of waiting for the planned time. Spends credits. Ask the person before calling.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      await loadOpenEvent(ctx, eventId);
      if (!ctx.store.sendThankYousNow) throw new ToolError('Sending needs the live database.');
      const r = await ctx.store.sendThankYousNow(eventId);
      await audit(ctx, eventId, 'thank_yous_now', `${r.queued} queued`);
      return r;
    },
  }),
];
