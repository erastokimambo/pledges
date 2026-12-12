// Prepaid message credits: what each kind of message used, and a statement of top-ups and use.
import { messageCredits } from './messages';
import type { Channel, MessageDoc, MessageKind, OrderDoc } from './types';

export const BILLING_TIME_ZONE = 'Africa/Dar_es_Salaam';
const billingDayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: BILLING_TIME_ZONE, dateStyle: 'short' });

/** Calendar day used by the statement and its date filters. */
export function billingDay(timestamp: string): string {
  const instant = new Date(timestamp);
  return Number.isNaN(instant.getTime()) ? timestamp.slice(0, 10) : billingDayFormat.format(instant);
}

export const USAGE_KINDS: MessageKind[] = ['pledge_request', 'reminder', 'card', 'thank_you', 'acknowledgement', 'summary', 'other'];

/** Credits a message took. Failed messages are refunded, so they count as 0. */
export function creditsOf(m: MessageDoc): number {
  if (m.status === 'failed') return 0;
  return m.credits ?? messageCredits(m.channel, m.body);
}

export interface UsageRow { id: MessageKind; sms: { n: number; units: number }; whatsapp: { n: number; units: number } }

/** One row per kind of message (reminder, invitation card…), split by channel. */
export function usageByKind(messages: MessageDoc[]): UsageRow[] {
  const rows = new Map<MessageKind, UsageRow>(USAGE_KINDS.map((k) => [k, { id: k, sms: { n: 0, units: 0 }, whatsapp: { n: 0, units: 0 } }]));
  for (const m of messages) {
    if (m.status === 'failed') continue;
    const r = rows.get(m.kind) ?? rows.get('other')!;
    const c = r[m.channel];
    c.n += 1;
    c.units += creditsOf(m);
  }
  return [...rows.values()];
}

export type StatementLine =
  | { id: string; at: string; type: 'order'; order: OrderDoc; change: number }
  | { id: string; at: string; type: 'use'; kind: MessageKind; channel: Channel; n: number; change: number };

/** Top-ups (orders) and use (messages grouped by day, kind and channel), newest first. */
export function statement(orders: OrderDoc[], messages: MessageDoc[]): StatementLine[] {
  const out: StatementLine[] = orders.map((o) => ({ id: `o-${o.id}`, at: o.createdAt, type: 'order', order: o, change: o.status === 'paid' && o.kind === 'sms' ? o.sms ?? 0 : 0 }));
  const groups = new Map<string, Extract<StatementLine, { type: 'use' }>>();
  for (const m of messages) {
    if (m.status === 'failed') continue;
    const day = billingDay(m.sentAt ?? m.createdAt);
    const key = `${day}|${m.kind}|${m.channel}`;
    const g = groups.get(key) ?? { id: `u-${key}`, at: m.sentAt ?? m.createdAt, type: 'use' as const, kind: m.kind, channel: m.channel, n: 0, change: 0 };
    g.n += 1;
    g.change -= creditsOf(m);
    if ((m.sentAt ?? m.createdAt) > g.at) g.at = m.sentAt ?? m.createdAt;
    groups.set(key, g);
  }
  out.push(...groups.values());
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
