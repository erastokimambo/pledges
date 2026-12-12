import { describe, expect, it } from 'vitest';
import { statement, usageByKind } from './billing';
import type { MessageDoc, OrderDoc } from './types';

const msg = (o: Partial<MessageDoc>): MessageDoc => ({ id: Math.random().toString(36), eventId: 'e', contactId: 'c', channel: 'sms', kind: 'reminder', body: 'hi', status: 'sent', createdAt: '2026-12-10T08:00:00Z', ...o });

describe('billing', () => {
  it('adds credits per kind and channel, failed messages refunded', () => {
    const rows = usageByKind([msg({ credits: 2 }), msg({}), msg({ status: 'failed', credits: 3 }), msg({ channel: 'whatsapp', kind: 'card' })]);
    const r = rows.find((x) => x.id === 'reminder')!;
    expect(r.sms).toEqual({ n: 2, units: 3 });
    expect(rows.find((x) => x.id === 'card')!.whatsapp).toEqual({ n: 1, units: 1 });
  });
  it('statement: paid SMS top-ups add, pending add nothing, use grouped by day', () => {
    const o = (x: Partial<OrderDoc>): OrderDoc => ({ id: 'o', eventId: 'e', kind: 'sms', sms: 500, amount: 17500, method: 'mpesa', payerPhone: '', reference: 'X', status: 'paid', createdAt: '2026-12-09T08:00:00Z', ...x } as OrderDoc);
    const s = statement([o({}), o({ id: 'p', status: 'pending', createdAt: '2026-12-11T08:00:00Z' })], [msg({}), msg({ createdAt: '2026-12-10T09:00:00Z' })]);
    expect(s.map((l) => l.change)).toEqual([0, -2, 500]);
  });
});
