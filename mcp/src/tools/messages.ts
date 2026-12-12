import { z } from 'zod';
import { paidByPledge } from '../../../web/src/domain/money';
import { NotEnoughCredits, TEMPLATES, fillTemplate, messageCredits } from '../../../web/src/domain/messages';
import type { MessageKind } from '../../../web/src/domain/types';
import { audit, cardTextUrl, formatDate, list, loadEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, tool } from './types';

const KINDS = ['pledge_request', 'reminder', 'card', 'thank_you', 'other'] as const satisfies readonly MessageKind[];

export const messageTools = [
  tool({
    name: 'list_messages',
    tier: 'committee',
    readOnly: true,
    description: 'Lists the message outbox (queued, sent, failed) for an event.',
    input: { eventId, status: z.enum(['queued', 'sent', 'failed']).optional(), limit: z.number().int().min(1).max(2000).default(200) },
    run: async (ctx, { eventId, status, limit }) => {
      await loadEvent(ctx, eventId);
      const rows = (await list(ctx, 'messages', eventId))
        .filter((m) => !status || m.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        total: rows.length,
        counts: { queued: rows.filter((m) => m.status === 'queued').length, sent: rows.filter((m) => m.status === 'sent').length, failed: rows.filter((m) => m.status === 'failed').length },
        messages: rows.slice(0, limit),
      };
    },
  }),

  tool({
    name: 'queue_messages',
    tier: 'committee',
    description:
      'Queues SMS or WhatsApp messages to a group of contacts. Each WhatsApp message uses one prepaid credit; each SMS uses one per 160-character part. ' +
      'Without body, the standard Swahili or English template for the kind is used. Placeholders: {name} {event} {date} {pledged} {paid} {balance} {link}. ' +
      'Audiences: balance (still owe on a pledge), all, no_pledge, cards (have an invitation card), or a list of contactIds. Opted-out contacts are always left out. ' +
      'Use dryRun to see the recipients, a sample and the credit cost first.',
    input: {
      eventId,
      channel: z.enum(['sms', 'whatsapp']),
      kind: z.enum(KINDS).default('reminder'),
      audience: z.enum(['balance', 'all', 'no_pledge', 'cards']).default('balance'),
      contactIds: z.array(z.string()).optional().describe('Send to exactly these contacts instead of an audience.'),
      language: z.enum(['sw', 'en']).default('sw'),
      body: z.string().optional(),
      dryRun: z.boolean().default(false),
    },
    run: async (ctx, a) => {
      const ev = a.dryRun ? await loadEvent(ctx, a.eventId) : await loadOpenEvent(ctx, a.eventId);
      const body = a.body ?? TEMPLATES[a.kind][a.language];
      if (!body.trim()) throw new ToolError('Write the message body for kind "other".');
      const [contacts, pledges, payments, cards] = await Promise.all([
        list(ctx, 'contacts', a.eventId), list(ctx, 'pledges', a.eventId), list(ctx, 'payments', a.eventId), list(ctx, 'cards', a.eventId),
      ]);
      const paid = paidByPledge(payments);
      const sums = new Map<string, { pledged: number; paid: number }>();
      for (const p of pledges) {
        const s = sums.get(p.contactId) ?? { pledged: 0, paid: 0 };
        sums.set(p.contactId, { pledged: s.pledged + p.amount, paid: s.paid + (paid.get(p.id) ?? 0) });
      }
      const only = a.contactIds ? new Set(a.contactIds) : null;
      const recipients = contacts
        .filter((c) => !c.optedOut)
        .filter((c) => {
          if (only) return only.has(c.id);
          const s = sums.get(c.id);
          if (a.audience === 'balance') return !!s && s.pledged > s.paid;
          if (a.audience === 'no_pledge') return !s;
          if (a.audience === 'cards') return cards.some((k) => k.contactId === c.id);
          return true;
        });
      const credits = a.channel === 'sms' ? ev.smsCredits : ev.whatsappCredits;
      const docs = recipients.map((c) => {
        const s = sums.get(c.id) ?? { pledged: 0, paid: 0 };
        const card = cards.find((k) => k.contactId === c.id);
        return {
          eventId: a.eventId, contactId: c.id, channel: a.channel, kind: a.kind, status: 'queued' as const,
          body: fillTemplate(body, { name: c.name, event: ev.name, date: formatDate(ev.date), pledged: s.pledged, paid: s.paid, link: card ? cardTextUrl(ctx, card.code) : '' }, a.channel),
        };
      });
      const needed = docs.reduce((n, d) => n + messageCredits(a.channel, d.body), 0);
      const summary = { recipients: docs.length, creditsNeeded: needed, creditsLeft: credits, sample: docs[0]?.body };
      if (a.dryRun) return { dryRun: true, ...summary, to: recipients.slice(0, 50).map((c) => c.name) };
      if (!docs.length) throw new ToolError('No contacts match that audience.');
      let spent: number;
      try {
        spent = await ctx.store.queueMessages(a.eventId, a.channel, a.kind, docs.map((d) => ({ contactId: d.contactId, body: d.body })));
      } catch (e) {
        if (e instanceof NotEnoughCredits) throw new ToolError(`${e.message} Ask a super admin for more.`);
        throw e;
      }
      await audit(ctx, a.eventId, 'queue_messages', `${docs.length} ${a.channel} ${a.kind}`);
      return { queued: docs.length, creditsSpent: spent, creditsLeft: credits - spent, sample: docs[0].body, note: 'Messages go out within a minute or two once the provider keys are set.' };
    },
  }),
];
