import { z } from 'zod';
import { makeCardCode } from '../../../web/src/domain/cardCode';
import type { CardDoc } from '../../../web/src/domain/types';
import { audit, cardUrl, clean, list, loadEvent, loadInEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, tool } from './types';

const type = z.enum(['single', 'double', 'family']);
const side = z.enum(['ours', 'in_laws']);
const DEFAULT_HEADCOUNT = { single: 1, double: 2, family: 4 } as const;

export const cardTools = [
  tool({
    name: 'list_cards',
    tier: 'committee',
    readOnly: true,
    description: 'Lists invitation cards with guest, type, headcount, RSVP, check-ins and the guest link.',
    input: { eventId, rsvp: z.enum(['yes', 'no', 'pending']).optional() },
    run: async (ctx, { eventId, rsvp }) => {
      await loadEvent(ctx, eventId);
      const cards = (await list(ctx, 'cards', eventId)).filter((c) => !rsvp || (c.rsvp ?? 'pending') === rsvp);
      return {
        total: cards.length,
        seats: cards.reduce((s, c) => s + c.headcount, 0),
        rsvp: {
          yes: cards.filter((c) => c.rsvp === 'yes').length,
          no: cards.filter((c) => c.rsvp === 'no').length,
          pending: cards.filter((c) => !c.rsvp || c.rsvp === 'pending').length,
        },
        cards: cards.map((c) => ({ ...c, link: cardUrl(ctx, c.code) })),
      };
    },
  }),

  tool({
    name: 'create_cards',
    tier: 'committee',
    description: 'Creates invitation cards, each with an unguessable link and QR code. With no contactIds, makes one for every contact who has no card yet.',
    input: {
      eventId,
      contactIds: z.array(z.string()).optional(),
      type: type.default('single'),
      headcount: z.number().int().min(1).max(20).optional().describe('Defaults: single 1, double 2, family 4.'),
      side: side.default('ours').describe('Contacts in the in_laws group are always marked in_laws.'),
    },
    run: async (ctx, { eventId, contactIds, type, headcount, side }) => {
      const ev = await loadOpenEvent(ctx, eventId);
      const [contacts, cards] = await Promise.all([list(ctx, 'contacts', eventId), list(ctx, 'cards', eventId)]);
      const has = new Set(cards.map((c) => c.contactId));
      const wanted = contactIds ? new Set(contactIds) : null;
      if (wanted) for (const id of wanted) if (!contacts.some((c) => c.id === id)) throw new ToolError(`No contact ${id} in this event.`);
      const targets = contacts.filter((c) => (!wanted || wanted.has(c.id)) && !has.has(c.id));
      const docs = targets.map((c) => {
        const code = makeCardCode();
        return clean({
          id: code, code, eventId, contactId: c.id, type, headcount: headcount ?? DEFAULT_HEADCOUNT[type],
          side: c.group === 'in_laws' ? 'in_laws' as const : side, rsvp: 'pending' as const, checkedIn: 0,
          guestName: c.name, eventName: ev.name, eventDate: ev.date, venue: ev.venue,
        });
      });
      if (docs.length) {
        await ctx.store.createMany('cards', docs);
        await audit(ctx, eventId, 'create_cards', `${docs.length} cards`);
      }
      return {
        created: docs.map((d) => ({ guest: d.guestName, code: d.code, link: cardUrl(ctx, d.code) })),
        skippedAlreadyHaveCard: (wanted ? [...wanted] : contacts.map((c) => c.id)).filter((id) => has.has(id)).length,
      };
    },
  }),

  tool({
    name: 'update_card',
    tier: 'committee',
    description: 'Changes a card\'s type, headcount or side, sets the RSVP, or records check-ins at the venue.',
    input: {
      eventId,
      code: z.string().describe('The card code (also its id).'),
      type: type.optional(),
      headcount: z.number().int().min(1).max(20).optional(),
      side: side.optional(),
      rsvp: z.enum(['yes', 'no', 'pending']).optional(),
      checkedIn: z.number().int().min(0).optional(),
    },
    run: async (ctx, { eventId, code, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      await loadInEvent(ctx, 'cards', code, eventId);
      const patch: Partial<CardDoc> = clean(rest);
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('cards', code, patch);
      await audit(ctx, eventId, 'edit_card', `${code}: ${Object.keys(patch).join(', ')}`);
      return { ok: true };
    },
  }),

  tool({
    name: 'remove_card',
    tier: 'committee',
    destructive: true,
    description: 'Deletes an invitation card; its link stops working.',
    input: { eventId, code: z.string() },
    run: async (ctx, { eventId, code }) => {
      await loadOpenEvent(ctx, eventId);
      const c = await loadInEvent(ctx, 'cards', code, eventId);
      await ctx.store.remove('cards', code);
      await audit(ctx, eventId, 'delete_card', `${c.guestName ?? c.contactId}`);
      return { ok: true };
    },
  }),
];
