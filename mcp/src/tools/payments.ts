import { z } from 'zod';
import type { PaymentDoc, PaymentMethod } from '../../../web/src/domain/types';
import { parseMoneySms, splitMessages } from '../../../web/src/domain/sms';
import { isDuplicateReference, matchPayment, outstanding } from '../../../web/src/domain/match';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent, type Ctx, ToolError } from '../context';
import { eventId, money, tool } from './types';

const METHODS = ['mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'cash', 'other'] as const satisfies readonly PaymentMethod[];

/** The contact's pledge with the largest balance left, so a payment goes where it is still owed. */
async function pledgeFor(ctx: Ctx, eventId: string, contactId: string, payments?: PaymentDoc[]) {
  const [pledges, pays] = await Promise.all([list(ctx, 'pledges', eventId), payments ?? list(ctx, 'payments', eventId)]);
  return pledges
    .filter((p) => p.contactId === contactId)
    .sort((a, b) => outstanding(b, pays) - outstanding(a, pays))[0]?.id;
}

export const paymentTools = [
  tool({
    name: 'list_payments',
    tier: 'committee',
    readOnly: true,
    description: 'Lists payments received, newest first. status "review" shows payments that still need to be matched to a contact.',
    input: {
      eventId,
      status: z.enum(['all', 'review', 'matched', 'unmatched']).default('all')
        .describe('"review" = anything not yet matched (review + unmatched).'),
      limit: z.number().int().min(1).max(2000).default(200),
    },
    run: async (ctx, { eventId, status, limit }) => {
      await loadEvent(ctx, eventId);
      const [payments, contacts] = await Promise.all([list(ctx, 'payments', eventId), list(ctx, 'contacts', eventId)]);
      const names = new Map(contacts.map((c) => [c.id, c.name]));
      const rows = payments
        .filter((p) => status === 'all' || (status === 'review' ? p.status !== 'matched' : p.status === status))
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
        .map(({ rawText: _raw, ...p }) => ({ ...p, matchedTo: p.contactId ? names.get(p.contactId) : undefined }));
      return { total: rows.length, payments: rows.slice(0, limit) };
    },
  }),

  tool({
    name: 'record_payment',
    tier: 'committee',
    description: 'Records a payment (cash, mobile money or bank) from a contact and counts it against their pledge. A reference already recorded is refused.',
    input: {
      eventId,
      contactId: z.string(),
      amount: money,
      method: z.enum(METHODS).default('cash'),
      reference: z.string().optional().describe('Transaction id from the mobile money or bank message.'),
      receivedAt: z.string().optional().describe('ISO date-time; defaults to now.'),
    },
    run: async (ctx, { eventId, contactId, amount, method, reference, receivedAt }) => {
      await loadOpenEvent(ctx, eventId);
      const c = await loadInEvent(ctx, 'contacts', contactId, eventId);
      const payments = await list(ctx, 'payments', eventId);
      if (isDuplicateReference(reference, payments)) throw new ToolError(`Reference ${reference} is already recorded.`);
      const p = await ctx.store.create('payments', clean({
        eventId, contactId, pledgeId: await pledgeFor(ctx, eventId, contactId, payments), amount, method,
        reference: reference?.toUpperCase(), receivedAt: receivedAt ?? new Date().toISOString(), status: 'matched' as const,
        source: method === 'cash' ? 'cash' as const : 'manual' as const, recordedBy: ctx.user.uid,
      }));
      await audit(ctx, eventId, 'record_payment', `${c.name}: ${amount}`);
      return p;
    },
  }),

  tool({
    name: 'import_payment_sms',
    tier: 'committee',
    description:
      'Reads pasted mobile money confirmation messages (M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank), separated by blank lines, ' +
      'and matches each to a contact by phone, then name, then amount. Clear matches are applied; unsure ones go to review. ' +
      'References already recorded are skipped. Use dryRun to preview first.',
    input: { eventId, text: z.string().min(10), dryRun: z.boolean().default(false) },
    run: async (ctx, { eventId, text, dryRun }) => {
      if (dryRun) await loadEvent(ctx, eventId); else await loadOpenEvent(ctx, eventId);
      const [contacts, pledges, payments] = await Promise.all([
        list(ctx, 'contacts', eventId), list(ctx, 'pledges', eventId), list(ctx, 'payments', eventId),
      ]);
      const names = new Map(contacts.map((c) => [c.id, c.name]));
      const seen = [...payments];
      const results = [];
      const fresh = [];
      let unreadable = 0;
      for (const raw of splitMessages(text)) {
        const p = parseMoneySms(raw);
        if (!p) { unreadable++; continue; }
        if (isDuplicateReference(p.reference, seen)) {
          results.push({ amount: p.amount, reference: p.reference, payer: p.payerName, outcome: 'already recorded (skipped)' });
          continue;
        }
        const m = matchPayment(p, contacts, pledges, seen);
        const doc = clean({
          eventId, amount: p.amount, method: p.method, reference: p.reference, payerName: p.payerName, payerPhone: p.payerPhone,
          receivedAt: p.receivedAt ?? new Date().toISOString(), status: m.status, contactId: m.contactId, pledgeId: m.pledgeId,
          source: 'pasted_sms' as const, rawText: p.raw, recordedBy: ctx.user.uid,
        });
        fresh.push(doc);
        seen.push({ ...doc, id: '_new', createdAt: '' } as PaymentDoc);
        results.push({
          amount: p.amount, method: p.method, reference: p.reference, payer: p.payerName, payerPhone: p.payerPhone,
          status: m.status, matchedTo: m.contactId ? names.get(m.contactId) : undefined, reason: m.reason,
        });
      }
      if (!dryRun && fresh.length) {
        await ctx.store.createMany('payments', fresh);
        await audit(ctx, eventId, 'paste_sms', `${fresh.length} payments`);
      }
      return {
        dryRun, added: dryRun ? 0 : fresh.length, wouldAdd: fresh.length, unreadable,
        needReview: fresh.filter((f) => f.status !== 'matched').length, results,
      };
    },
  }),

  tool({
    name: 'update_payment',
    tier: 'committee',
    description: 'Confirms who a payment came from (assigns it to a contact and their pledge, status becomes matched), or corrects amount or reference.',
    input: {
      eventId,
      paymentId: z.string(),
      contactId: z.string().optional(),
      amount: money.optional(),
      reference: z.string().optional(),
    },
    run: async (ctx, { eventId, paymentId, contactId, amount, reference }) => {
      await loadOpenEvent(ctx, eventId);
      await loadInEvent(ctx, 'payments', paymentId, eventId);
      const patch: Partial<PaymentDoc> = clean({ amount, reference: reference?.toUpperCase() });
      if (reference) {
        const others = (await list(ctx, 'payments', eventId)).filter((p) => p.id !== paymentId);
        if (isDuplicateReference(reference, others)) throw new ToolError(`Reference ${reference} is already recorded.`);
      }
      let who: string | undefined;
      if (contactId) {
        who = (await loadInEvent(ctx, 'contacts', contactId, eventId)).name;
        patch.contactId = contactId;
        patch.status = 'matched';
        const pl = await pledgeFor(ctx, eventId, contactId);
        if (pl) patch.pledgeId = pl;
      }
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('payments', paymentId, patch);
      await audit(ctx, eventId, who ? 'confirm_payment' : 'edit_payment', who ? `${who}: ${paymentId}` : paymentId);
      return { ok: true, changed: Object.keys(patch) };
    },
  }),

  tool({
    name: 'remove_payment',
    tier: 'committee',
    destructive: true,
    description: 'Deletes a payment record (for example one entered twice).',
    input: { eventId, paymentId: z.string() },
    run: async (ctx, { eventId, paymentId }) => {
      await loadOpenEvent(ctx, eventId);
      const p = await loadInEvent(ctx, 'payments', paymentId, eventId);
      await ctx.store.remove('payments', paymentId);
      await audit(ctx, eventId, 'delete_payment', `${paymentId}: ${p.amount}`);
      return { ok: true };
    },
  }),
];
