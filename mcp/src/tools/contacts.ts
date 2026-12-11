import { z } from 'zod';
import { CONTACT_GROUPS, type ContactDoc } from '../../../web/src/domain/types';
import { normalizePhone } from '../../../web/src/domain/phone';
import { newId } from '../../../web/src/data/repo';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, money, tool } from './types';

const group = z.enum(CONTACT_GROUPS);

export const contactTools = [
  tool({
    name: 'list_contacts',
    tier: 'committee',
    readOnly: true,
    description: 'Lists an event\'s contacts (guests and contributors). Optional search by name or phone, and group filter.',
    input: {
      eventId,
      search: z.string().optional(),
      group: group.optional(),
      limit: z.number().int().min(1).max(2000).default(200),
    },
    run: async (ctx, { eventId, search, group, limit }) => {
      await loadEvent(ctx, eventId);
      const q = search?.toLowerCase();
      const qPhone = normalizePhone(search);
      const rows = (await list(ctx, 'contacts', eventId))
        .filter((c) => !group || c.group === group)
        .filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(search!) || (!!qPhone && c.phone === qPhone))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { total: rows.length, contacts: rows.slice(0, limit) };
    },
  }),

  tool({
    name: 'add_contacts',
    tier: 'committee',
    description:
      'Adds one or more contacts (up to 500). Phone numbers are stored as +255XXXXXXXXX; numbers already in the event are skipped. ' +
      'Give pledgeAmount to record a pledge for the new contact at the same time.',
    input: {
      eventId,
      contacts: z.array(z.object({
        name: z.string().min(1),
        phone: z.string().describe('Tanzanian number, e.g. 0712 345 678 or +255712345678'),
        group: group.default('other'),
        notes: z.string().optional(),
        pledgeAmount: money.optional(),
      })).min(1).max(500),
    },
    run: async (ctx, { eventId, contacts }) => {
      await loadOpenEvent(ctx, eventId);
      const existing = new Set((await list(ctx, 'contacts', eventId)).map((c) => c.phone));
      const batch = newId();
      const added: ContactDoc[] = [];
      const skipped: { name: string; phone: string; reason: string }[] = [];
      const pledges: { contactId: string; amount: number }[] = [];
      const docs = [];
      for (const c of contacts) {
        const phone = normalizePhone(c.phone);
        if (!phone) { skipped.push({ name: c.name, phone: c.phone, reason: 'not a valid Tanzanian number' }); continue; }
        if (existing.has(phone)) { skipped.push({ name: c.name, phone: c.phone, reason: 'already a contact' }); continue; }
        existing.add(phone);
        const id = newId();
        docs.push(clean({ id, eventId, name: c.name.trim(), phone, group: c.group, notes: c.notes, importBatchId: batch }));
        if (c.pledgeAmount) pledges.push({ contactId: id, amount: c.pledgeAmount });
      }
      if (docs.length) added.push(...(await ctx.store.createMany('contacts', docs)));
      if (pledges.length) {
        const today = new Date().toISOString().slice(0, 10);
        await ctx.store.createMany('pledges', pledges.map((p) => ({ eventId, ...p, pledgedOn: today, importBatchId: batch })));
      }
      if (added.length) await audit(ctx, eventId, 'add_contacts', `${added.length} contacts, ${pledges.length} pledges`);
      return { added: added.map((c) => ({ id: c.id, name: c.name, phone: c.phone })), pledgesAdded: pledges.length, skipped, importBatchId: batch };
    },
  }),

  tool({
    name: 'update_contact',
    tier: 'committee',
    description: 'Changes a contact\'s name, phone, group, notes, or marks them as opted out of messages.',
    input: {
      eventId,
      contactId: z.string(),
      name: z.string().min(1).optional(),
      phone: z.string().optional(),
      group: group.optional(),
      notes: z.string().optional(),
      optedOut: z.boolean().optional(),
    },
    run: async (ctx, { eventId, contactId, phone, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      await loadInEvent(ctx, 'contacts', contactId, eventId);
      const patch: Partial<ContactDoc> = clean(rest);
      if (phone !== undefined) {
        const p = normalizePhone(phone);
        if (!p) throw new ToolError(`${phone} is not a valid Tanzanian number.`);
        const clash = (await list(ctx, 'contacts', eventId)).find((c) => c.phone === p && c.id !== contactId);
        if (clash) throw new ToolError(`${clash.name} already has that number.`);
        patch.phone = p;
      }
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('contacts', contactId, patch);
      await audit(ctx, eventId, 'update_contact', contactId);
      return { ok: true, changed: Object.keys(patch) };
    },
  }),

  tool({
    name: 'remove_contact',
    tier: 'committee',
    destructive: true,
    description: 'Removes a contact. Their pledges are removed too unless keepPledges is true.',
    input: { eventId, contactId: z.string(), keepPledges: z.boolean().default(false) },
    run: async (ctx, { eventId, contactId, keepPledges }) => {
      await loadOpenEvent(ctx, eventId);
      const c = await loadInEvent(ctx, 'contacts', contactId, eventId);
      const removedPledges = keepPledges ? 0 : await ctx.store.removeWhere('pledges', eventId, 'contactId', contactId);
      await ctx.store.remove('contacts', contactId);
      await audit(ctx, eventId, 'delete_contact', c.name);
      return { ok: true, removed: c.name, removedPledges };
    },
  }),
];
