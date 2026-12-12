import type { SupabaseClient } from '@supabase/supabase-js';
import type { CollectionMap, CollectionName, ThankYouPlanDoc } from '../domain/types';
import { type CheckInResult, type DataStore, newId } from './repo';
import { NotEnoughCredits } from '../domain/messages';

// Supabase (Postgres) implementation of the DataStore. Access is enforced by the Row-Level Security
// policies in supabase/migrations; this file only maps the app's camelCase documents to snake_case rows.

/** Table for each collection (the only one whose name changes is budgetItems). */
export const TABLE: Record<CollectionName, string> = {
  events: 'events', members: 'members', contacts: 'contacts', pledges: 'pledges', payments: 'payments',
  budgetItems: 'budget_items', cards: 'cards', messages: 'messages', audit: 'audit', orders: 'orders', meetings: 'meetings', thankYouPlans: 'thank_you_plans',
  moneyIn: 'money_in', vendorPayments: 'vendor_payments', autoMessages: 'auto_messages', wishes: 'wishes',
};

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** App document -> row. Undefined fields are left out, so a patch only touches what it names. */
export function toRow(doc: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) if (v !== undefined) out[snake(k)] = v;
  return out;
}

/** Row -> app document. Nulls become absent fields, as they were in Firestore. */
export function fromRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== null) out[camel(k)] = v;
  return out as T;
}

const PAGE = 1000; // PostgREST returns at most this many rows per request.
const CHUNK = 500;

function fail(e: { message: string; code?: string } | null): void {
  if (e) throw Object.assign(new Error(e.message), { code: e.code });
}

export function createSupabaseStore(sb: SupabaseClient): DataStore {
  const now = () => new Date().toISOString();
  const table = (c: CollectionName) => sb.from(TABLE[c]);

  /** Reads every row of one subscription, page by page. */
  async function readAll<K extends CollectionName>(coll: K, eventId: string | null): Promise<CollectionMap[K][]> {
    const rows: CollectionMap[K][] = [];
    for (let from = 0; ; from += PAGE) {
      let q = table(coll).select('*').order('created_at').order('id').range(from, from + PAGE - 1);
      if (coll === 'events') { if (eventId) q = q.eq('id', eventId); }
      else q = q.eq('event_id', eventId ?? '__none__');
      const { data, error } = await q;
      fail(error);
      rows.push(...(data ?? []).map((r) => fromRow<CollectionMap[K]>(r)));
      if (!data || data.length < PAGE) return rows;
    }
  }

  let channelSeq = 0;

  return {
    subscribe(coll, eventId, cb) {
      let alive = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let running = false, again = false;
      const load = async () => {
        if (running) { again = true; return; }
        running = true;
        try {
          const rows = await readAll(coll, eventId);
          if (alive) cb(rows);
        } catch (e) {
          console.warn(`[pledges] ${coll}:`, (e as Error).message);
          if (alive) cb([]);
        } finally {
          running = false;
          if (again && alive) { again = false; void load(); }
        }
      };
      // Bursts of changes (an import of 500 contacts) cause one reload, not 500.
      const soon = () => { clearTimeout(timer); timer = setTimeout(load, 150); };

      const filter = coll === 'events' ? (eventId ? `id=eq.${eventId}` : undefined) : `event_id=eq.${eventId ?? '__none__'}`;
      const channel = sb
        .channel(`pledges:${TABLE[coll]}:${eventId ?? 'all'}:${++channelSeq}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: TABLE[coll], ...(filter ? { filter } : {}) }, soon)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: TABLE[coll], ...(filter ? { filter } : {}) }, soon)
        // Realtime cannot filter deletes, so any delete in the table triggers a (cheap, RLS-limited) reload.
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: TABLE[coll] }, soon)
        .subscribe((status) => { if (status === 'SUBSCRIBED') soon(); });
      void load();
      return () => { alive = false; clearTimeout(timer); void sb.removeChannel(channel); };
    },

    list: (coll, eventId) => readAll(coll, eventId),

    async get(coll, id) {
      const { data, error } = await table(coll).select('*').eq('id', id).maybeSingle();
      fail(error);
      return data ? fromRow(data) : null;
    },

    async create(coll, d) {
      const full = { ...d, id: d.id ?? newId(), createdAt: d.createdAt ?? now() } as CollectionMap[typeof coll];
      const { error } = await table(coll).insert(toRow(full as unknown as Record<string, unknown>));
      fail(error);
      return full;
    },

    async createMany(coll, docs) {
      const out = docs.map((d) => ({ ...d, id: d.id ?? newId(), createdAt: d.createdAt ?? now() }) as CollectionMap[typeof coll]);
      for (let i = 0; i < out.length; i += CHUNK) {
        const { error } = await table(coll).insert(out.slice(i, i + CHUNK).map((d) => toRow(d as unknown as Record<string, unknown>)));
        fail(error);
      }
      return out;
    },

    async update(coll, id, patch) {
      const { error } = await table(coll).update(toRow(patch as Record<string, unknown>)).eq('id', id);
      fail(error);
    },

    async remove(coll, id) {
      const { error } = await table(coll).delete().eq('id', id);
      fail(error);
    },

    async removeWhere(coll, eventId, field, value) {
      const { error, count } = await table(coll).delete({ count: 'exact' }).eq('event_id', eventId).eq(snake(String(field)), value);
      fail(error);
      return count ?? 0;
    },

    async findCardByCode(code) {
      const { data, error } = await sb.rpc('get_card', { card_code: code });
      fail(error);
      const row = Array.isArray(data) ? data[0] : data;
      return row ? fromRow<CollectionMap['cards']>(row) : null;
    },

    async openCard(code) {
      const { data, error } = await sb.rpc('open_card', { card_code: code });
      fail(error);
      const row = Array.isArray(data) ? data[0] : data;
      return row ? fromRow<CollectionMap['cards']>(row) : null;
    },

    async rsvp(code, answer) {
      const { error } = await sb.rpc('rsvp', { card_code: code, answer });
      fail(error);
    },

    async sendSummaryNow(eventId) {
      const { data, error } = await sb.rpc('send_summary_now', { p_event_id: eventId });
      if (error?.message === 'insufficient_credits') throw new NotEnoughCredits('sms', 1, 0);
      fail(error);
      return String(data ?? '');
    },

    async getSetting<T>(key: string) {
      const { data, error } = await sb.from('settings').select('value').eq('key', key).maybeSingle();
      fail(error);
      return (data?.value as T) ?? null;
    },

    async setSetting(key, value) {
      const updatedAt = now();
      const { error } = await sb.from('settings').upsert({ key, value: { ...value, updatedAt }, updated_at: updatedAt });
      fail(error);
    },

    async queueMessages(eventId, channel, kind, items) {
      const { data, error } = await sb.rpc('queue_messages', {
        p_event_id: eventId, p_channel: channel, p_kind: kind,
        p_items: items.map((i) => ({ id: newId(), contact_id: i.contactId, body: i.body })),
      });
      if (error?.message === 'insufficient_credits') {
        // detail: "<needed> <channel> credits needed, <left> left"
        const [needed, left] = (error.details?.match(/\d+/g) ?? []).map(Number);
        throw new NotEnoughCredits(channel, needed ?? 0, left ?? 0);
      }
      fail(error);
      return Number(data ?? 0);
    },

    async checkIn(op) {
      const { data, error } = await sb.rpc('check_in', { op_id: op.id, card_code: op.code, people: op.people, scanned_at: op.at });
      fail(error);
      const r = (data ?? {}) as Record<string, unknown>;
      return {
        status: r.status as CheckInResult['status'], cardId: r.card_id as string | undefined,
        guestName: (r.guest_name as string | null) ?? undefined, headcount: r.headcount as number | undefined,
        checkedIn: r.checked_in as number | undefined,
      };
    },

    async undoCheckIn(opId) {
      const { data, error } = await sb.rpc('undo_check_in', { op_id: opId });
      fail(error);
      return data == null ? null : Number(data);
    },

    async sendThankYousNow(eventId) {
      const { data, error } = await sb.rpc('send_thank_yous_now', { p_event_id: eventId });
      fail(error);
      const r = (data ?? {}) as { queued?: number; status?: ThankYouPlanDoc['status']; note?: string };
      return { queued: Number(r.queued ?? 0), status: r.status ?? 'waiting', note: r.note ?? '' };
    },

    async claimInvites() {
      const { data, error } = await sb.rpc('claim_invites');
      fail(error);
      return Number(data ?? 0);
    },

    async requestOrder(o) {
      const { data, error } = await sb.rpc('request_order', {
        event_id: o.eventId, kind: o.kind, plan: o.plan ?? null, sms: o.sms ?? null,
        method: o.method, payer_phone: o.payerPhone, reference: o.reference, brief: o.brief ?? null,
      });
      fail(error);
      const row = Array.isArray(data) ? data[0] : data;
      return fromRow<CollectionMap['orders']>(row);
    },

    async listOrders(onlyPending) {
      let q = sb.from('orders').select('*').order('created_at', { ascending: false }).limit(500);
      if (onlyPending) q = q.eq('status', 'pending');
      const { data, error } = await q;
      fail(error);
      return (data ?? []).map((r) => fromRow<CollectionMap['orders']>(r));
    },

    async decideOrder(id, decision, note) {
      const { error } = await sb.rpc(decision === 'paid' ? 'confirm_order' : 'reject_order', { order_id: id, note: note ?? null });
      fail(error);
    },

    async setEventPlan(eventId, plan) {
      const { error } = await sb.rpc('set_event_plan', { event_id: eventId, plan });
      fail(error);
    },

    async accountDeletion() {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) return null;
      const { data, error } = await sb.from('account_deletions').select('purge_after, requested_at').eq('user_id', u.user.id).maybeSingle();
      fail(error);
      return data ? { purgeAfter: data.purge_after as string, requestedAt: data.requested_at as string } : null;
    },
    async requestAccountDeletion(reason) {
      const { data, error } = await sb.rpc('request_account_deletion', { p_reason: reason });
      fail(error);
      return data as string;
    },
    async cancelAccountDeletion() {
      const { error } = await sb.rpc('cancel_account_deletion');
      fail(error);
    },
    async deleteEvent(eventId) {
      const { error } = await sb.rpc('delete_event', { p_event_id: eventId });
      fail(error);
    },
    async forgetGuest(code) {
      const { data, error } = await sb.rpc('forget_guest', { card_code: code });
      fail(error);
      return !!data;
    },
    async archiveEvent(eventId) {
      const { error } = await sb.rpc('archive_event', { p_event_id: eventId });
      fail(error);
    },
    async restoreEvent(eventId) {
      const { error } = await sb.rpc('restore_event', { p_event_id: eventId });
      fail(error);
    },
    async leaveWish(code, message) {
      const { data, error } = await sb.rpc('leave_wish', { card_code: code, message });
      fail(error);
      return String(data);
    },
    async cardWishes(code) {
      const { data, error } = await sb.rpc('card_wishes', { card_code: code });
      fail(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => fromRow<{ id: string; body: string; createdAt: string }>(r));
    },
  } satisfies DataStore;
}
