// Demo store kept in the browser, so the app runs before Firebase is set up.
// Same interface as the Firestore store.

import type { CollectionMap, CollectionName, ID } from '../domain/types';
import { type DataStore, type NewDoc, newId, queueMessagesLocally } from './repo';
import { seedDemo, seedMeetings, seedMessages, seedVendorDetails } from './seed';
import { thankYouKey, thankYouRecipients } from '../domain/thankYou';
import { NotEnoughCredits, messageCredits } from '../domain/messages';
import { summaryText } from '../domain/autoMessages';
import { cleanReference, planOf, upgradeCost } from '../domain/plans';
import { DEFAULT_PRICING, PRICING_KEY, cardDesignPrice, planLimits, planPrice, type Pricing } from '../site/pricing';

const KEY = 'epp-demo-v1';
// Same format as date() in components/ui.tsx.
const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
type DB = { [K in CollectionName]: CollectionMap[K][] };

const empty = (): DB => ({
  events: [], members: [], contacts: [], pledges: [], payments: [], budgetItems: [], cards: [], messages: [], audit: [], orders: [], meetings: [], thankYouPlans: [], moneyIn: [], vendorPayments: [], autoMessages: [], wishes: [],
});

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db: DB = { ...empty(), ...JSON.parse(raw) };
      // Demo data saved before sample meetings existed: add them once.
      if (!localStorage.getItem(`${KEY}-meetings-v1`)) {
        localStorage.setItem(`${KEY}-meetings-v1`, '1');
        if (db.events.some((e) => e.id === 'demo-wedding') && !db.meetings.some((m) => m.eventId === 'demo-wedding')) { seedMeetings(db); save(db); }
      }
      if (!localStorage.getItem(`${KEY}-vendors-v1`)) {
        localStorage.setItem(`${KEY}-vendors-v1`, '1');
        seedVendorDetails(db); save(db);
      }
      if (!localStorage.getItem(`${KEY}-messages-v1`)) {
        localStorage.setItem(`${KEY}-messages-v1`, '1');
        seedMessages(db); save(db);
      }
      return db;
    }
  } catch { /* storage unavailable */ }
  const db = seedDemo(empty());
  seedMessages(db);
  try { localStorage.setItem(`${KEY}-meetings-v1`, '1'); localStorage.setItem(`${KEY}-vendors-v1`, '1'); localStorage.setItem(`${KEY}-messages-v1`, '1'); } catch { /* ignore */ }
  save(db);
  return db;
}

function save(db: DB) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* ignore */ }
}

export function resetDemo() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  location.reload();
}

// Demo check-in log (op id -> scan), so a replayed scan is not counted twice, like check_ins on Supabase.
type CheckInLog = Record<string, { cardId: ID; people: number }>;
function checkInLog(): CheckInLog {
  try { return JSON.parse(localStorage.getItem(`${KEY}-checkins`) ?? '{}') as CheckInLog; } catch { return {}; }
}
function saveCheckInLog(log: CheckInLog) {
  try { localStorage.setItem(`${KEY}-checkins`, JSON.stringify(log)); } catch { /* ignore */ }
}

export function createLocalStore(): DataStore {
  let db = load();
  const listeners = new Set<() => void>();
  const emit = () => { save(db); listeners.forEach((l) => l()); };
  const rows = <K extends CollectionName>(c: K) => db[c] as CollectionMap[K][];
  const byEvent = <K extends CollectionName>(c: K, eventId: ID | null) =>
    rows(c).filter((r) => (eventId === null ? true : c === 'events' ? r.id === eventId : (r as { eventId?: ID }).eventId === eventId));

  return {
    subscribe(coll, eventId, cb) {
      const run = () => cb([...byEvent(coll, eventId)]);
      listeners.add(run);
      queueMicrotask(run);
      return () => listeners.delete(run);
    },
    async get(coll, id) {
      return rows(coll).find((r) => r.id === id) ?? null;
    },
    async create(coll, doc) {
      const full = { ...doc, id: doc.id ?? newId(), createdAt: doc.createdAt ?? new Date().toISOString() } as CollectionMap[typeof coll];
      (db[coll] as unknown[]).push(full);
      emit();
      return full;
    },
    async createMany(coll, docs) {
      const out = docs.map((d) => ({ ...d, id: d.id ?? newId(), createdAt: d.createdAt ?? new Date().toISOString() })) as CollectionMap[typeof coll][];
      (db[coll] as unknown[]).push(...out);
      emit();
      return out;
    },
    async update(coll, id, patch) {
      db = { ...db, [coll]: rows(coll).map((r) => (r.id === id ? { ...r, ...patch } : r)) };
      // Like the database's cards_follow_event: cards carry the event's name, date, venue and map link.
      if (coll === 'events') {
        const e = rows('events').find((x) => x.id === id);
        if (e) db = { ...db, cards: rows('cards').map((c) => (c.eventId === id ? { ...c, eventName: e.name, eventDate: e.date, venue: e.venue, venueUrl: e.venueUrl || undefined } : c)) };
      }
      emit();
    },
    async remove(coll, id) {
      db = { ...db, [coll]: rows(coll).filter((r) => r.id !== id) };
      emit();
    },
    async removeWhere(coll, eventId, field, value) {
      const before = rows(coll).length;
      db = {
        ...db,
        [coll]: rows(coll).filter((r) => !((r as { eventId?: ID }).eventId === eventId && (r as unknown as Record<string, unknown>)[field as string] === value)),
      };
      emit();
      return before - rows(coll).length;
    },
    async findCardByCode(code) {
      return rows('cards').find((c) => c.code === code) ?? null;
    },
    async openCard(code) {
      const at = new Date().toISOString();
      db = { ...db, cards: rows('cards').map((c) => (c.code === code ? { ...c, openedAt: c.openedAt ?? at, openCount: (c.openCount ?? 0) + 1 } : c)) };
      emit();
      return rows('cards').find((c) => c.code === code) ?? null;
    },
    // Demo versions of the PDPA tools (no code needed: there is no real account here).
    async deleteEvent(eventId) {
      const next = { ...db } as typeof db;
      for (const c of Object.keys(db) as CollectionName[]) {
        (next as Record<string, unknown[]>)[c] = (db[c] as unknown as { id: ID; eventId?: ID }[])
          .filter((r) => (c === 'events' ? r.id !== eventId : r.eventId !== eventId));
      }
      db = next;
      emit();
    },
    // Demo archive / restore (the database checks owner or manager; the demo user is the owner).
    async archiveEvent(eventId) {
      db = { ...db, events: rows('events').map((e) => (e.id === eventId ? { ...e, status: 'closed' as const, archivedAt: new Date().toISOString() } : e)) };
      emit();
    },
    async restoreEvent(eventId) {
      db = { ...db, events: rows('events').map((e) => (e.id === eventId ? { ...e, status: 'active' as const, archivedAt: undefined } : e)) };
      emit();
    },
    async leaveWish(code, message) {
      const card = rows('cards').find((c) => c.code === code);
      if (!card) throw new Error('card_not_found');
      const body = message.trim();
      if (!body) throw new Error('empty_wish');
      if (body.length > 500) throw new Error('wish_too_long');
      if (rows('events').find((e) => e.id === card.eventId)?.status === 'closed') throw new Error('event_archived');
      if (rows('wishes').filter((w) => w.cardId === card.id).length >= 5) throw new Error('too_many_wishes');
      const w = { id: newId(), eventId: card.eventId, cardId: card.id, guestName: card.guestName ?? '', body, hidden: false, createdAt: new Date().toISOString() };
      db = { ...db, wishes: [...rows('wishes'), w] };
      emit();
      return w.id;
    },
    async cardWishes(code) {
      const card = rows('cards').find((c) => c.code === code);
      return rows('wishes').filter((w) => w.cardId === card?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(({ id, body, createdAt }) => ({ id, body, createdAt }));
    },
    async forgetGuest(code) {
      const card = rows('cards').find((c) => c.code === code);
      if (!card) return false;
      const same = (r: { eventId: ID; contactId?: ID }) => r.eventId === card.eventId && r.contactId === card.contactId;
      const theirCards = new Set(rows('cards').filter(same).map((c) => c.id));
      db = {
        ...db,
        wishes: rows('wishes').filter((w) => !theirCards.has(w.cardId)),
        cards: rows('cards').map((c) => (same(c) ? { ...c, guestName: undefined } : c)),
        contacts: rows('contacts').map((c) => (c.id === card.contactId ? { ...c, name: 'Removed guest', phone: '', notes: undefined, optedOut: true } : c)),
        messages: rows('messages').filter((m) => !same(m)),
        payments: rows('payments').map((p) => (same(p) ? { ...p, payerName: undefined, payerPhone: undefined, rawText: undefined } : p)),
      };
      emit();
      return true;
    },
    async rsvp(code, answer) {
      const at = new Date().toISOString();
      db = { ...db, cards: rows('cards').map((c) => (c.code === code ? { ...c, rsvp: answer, rsvpAt: at, openedAt: c.openedAt ?? at } : c)) };
      emit();
    },
    // Demo version of send_summary_now(): the same text, queued to the chosen phone.
    async sendSummaryNow(eventId) {
      const a = rows('autoMessages').find((x) => x.eventId === eventId);
      if (!a?.summaryPhone) throw new Error('summary_phone_missing');
      const byEvent = <K extends CollectionName>(c: K) => rows(c).filter((r) => (r as { eventId?: ID }).eventId === eventId);
      const ev = rows('events').find((e) => e.id === eventId);
      const body = summaryText({ event: ev, pledges: byEvent('pledges'), payments: byEvent('payments'), cards: byEvent('cards') }, new Date());
      const left = a.summaryChannel === 'sms' ? ev?.smsCredits ?? 0 : ev?.whatsappCredits ?? 0;
      const needed = messageCredits(a.summaryChannel, body);
      if (needed > left) throw new NotEnoughCredits(a.summaryChannel, needed, left);
      await this.create('messages', { eventId, contactId: '_summary', toPhone: a.summaryPhone, channel: a.summaryChannel, kind: 'summary', body, status: 'queued', credits: needed });
      await this.update('events', eventId, a.summaryChannel === 'sms' ? { smsCredits: left - needed } : { whatsappCredits: left - needed });
      return body;
    },
    async checkIn(op) {
      const card = rows('cards').find((c) => c.code === op.code);
      if (!card) return { status: 'unknown' as const };
      const log = checkInLog();
      if (log[op.id]) return { status: 'repeat' as const, cardId: card.id, guestName: card.guestName, headcount: card.headcount, checkedIn: card.checkedIn };
      log[op.id] = { cardId: card.id, people: op.people };
      saveCheckInLog(log);
      const checkedIn = card.checkedIn + op.people;
      db = { ...db, cards: rows('cards').map((c) => (c.id === card.id ? { ...c, checkedIn, arrivedAt: c.arrivedAt ?? op.at } : c)) };
      emit();
      return { status: checkedIn > card.headcount ? 'over' as const : 'ok' as const, cardId: card.id, guestName: card.guestName, headcount: card.headcount, checkedIn };
    },
    async undoCheckIn(opId) {
      const log = checkInLog();
      const op = log[opId];
      if (!op) return null;
      delete log[opId];
      saveCheckInLog(log);
      const card = rows('cards').find((c) => c.id === op.cardId);
      if (!card) return null;
      const checkedIn = Math.max(0, card.checkedIn - op.people);
      db = { ...db, cards: rows('cards').map((c) => (c.id === card.id ? { ...c, checkedIn, arrivedAt: checkedIn ? c.arrivedAt : undefined } : c)) };
      emit();
      return checkedIn;
    },
    async getSetting<T>(key: string) {
      try {
        const raw = localStorage.getItem(`epp-setting-${key}`);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch { return null; }
    },
    async setSetting(key, value) {
      try { localStorage.setItem(`epp-setting-${key}`, JSON.stringify(value)); } catch { /* ignore */ }
    },
    // Demo version of send_thank_yous_now(): same people, once each, credits checked in the browser.
    async sendThankYousNow(eventId) {
      const plan = rows('thankYouPlans').find((p) => p.eventId === eventId);
      if (!plan) return { queued: 0, status: 'waiting' as const, note: '' };
      const ev = rows('events').find((e) => e.id === eventId);
      const byEvent = <K extends CollectionName>(c: K) => rows(c).filter((r) => (r as { eventId?: ID }).eventId === eventId);
      const thanked = new Set(byEvent('messages').map((m) => m.dedupeKey).filter(Boolean));
      const fresh = thankYouRecipients(plan, { event: ev, contacts: byEvent('contacts'), pledges: byEvent('pledges'), payments: byEvent('payments'), cards: byEvent('cards') }, date)
        .filter((r) => !thanked.has(thankYouKey(r.contact.id)));
      const left = plan.channel === 'sms' ? ev?.smsCredits ?? 0 : ev?.whatsappCredits ?? 0;
      const needed = fresh.reduce((n, r) => n + messageCredits(plan.channel, r.body), 0);
      let status: 'no_credits' | 'done' = 'done';
      let note = fresh.length ? `${fresh.length} thank-yous queued` : plan.lastNote ?? 'Nobody to thank yet';
      if (needed > left) {
        status = 'no_credits';
        note = `${fresh.length} thank-yous waiting: not enough ${plan.channel === 'sms' ? 'SMS' : 'WhatsApp'} credits`;
      } else if (fresh.length) {
        await this.createMany('messages', fresh.map((r) => ({
          eventId, contactId: r.contact.id, channel: plan.channel, kind: 'thank_you' as const, body: r.body, status: 'queued' as const,
          credits: messageCredits(plan.channel, r.body), dedupeKey: thankYouKey(r.contact.id),
        })));
        await this.update('events', eventId, plan.channel === 'sms' ? { smsCredits: left - needed } : { whatsappCredits: left - needed });
      }
      const queued = rows('messages').filter((m) => m.eventId === eventId && m.dedupeKey?.startsWith('thank_you:')).length;
      await this.update('thankYouPlans', plan.id, { status, lastNote: note, queued, lastRunAt: new Date().toISOString() });
      return { queued: status === 'done' ? fresh.length : 0, status, note };
    },
    async queueMessages(eventId, channel, kind, items) {
      return queueMessagesLocally(this, eventId, channel, kind, items);
    },
    // Demo versions of the database functions in the plans migration (no checks beyond the basics).
    async requestOrder(o) {
      const ev = rows('events').find((e) => e.id === o.eventId);
      if (!ev) throw new Error('No such event');
      const pricing = await this.getSetting!<Pricing>(PRICING_KEY) ?? DEFAULT_PRICING;
      const brief = o.brief?.trim();
      if (o.kind === 'design' && !brief) throw new Error('Tell us what the card should look like');
      const amount = o.kind === 'plan'
        ? upgradeCost(planPrice(pricing, planOf(ev)), planPrice(pricing, o.plan!))
        : o.kind === 'design' ? cardDesignPrice(pricing)
        : pricing.smsBundles.find((b) => b.sms === o.sms)?.price ?? 0;
      const order = await this.create('orders', {
        eventId: o.eventId, kind: o.kind, plan: o.plan, sms: o.sms, brief: o.kind === 'design' ? brief : undefined, amount, method: o.method,
        payerPhone: o.payerPhone, reference: cleanReference(o.reference), status: 'pending',
      });
      return order;
    },
    async listOrders(onlyPending) {
      return rows('orders').filter((o) => !onlyPending || o.status === 'pending').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async decideOrder(id, decision, note) {
      const o = rows('orders').find((x) => x.id === id);
      if (!o || o.status !== 'pending') throw new Error('No pending order');
      if (decision === 'paid') {
        if (o.kind === 'plan') await this.setEventPlan!(o.eventId, o.plan!);
        else if (o.kind === 'sms') {
          const ev = rows('events').find((e) => e.id === o.eventId)!;
          await this.update('events', ev.id, { smsCredits: ev.smsCredits + (o.sms ?? 0) });
        }
      }
      await this.update('orders', id, { status: decision, note, decidedAt: new Date().toISOString() });
    },
    async setEventPlan(eventId, plan) {
      const ev = rows('events').find((e) => e.id === eventId);
      if (!ev) return;
      const pricing = await this.getSetting!<Pricing>(PRICING_KEY) ?? DEFAULT_PRICING;
      const extra = Math.max(0, planLimits(pricing, plan).sms - planLimits(pricing, planOf(ev)).sms);
      await this.update('events', eventId, { plan, planChangedAt: new Date().toISOString(), smsCredits: ev.smsCredits + extra });
    },
  } satisfies DataStore;
}

export type { NewDoc };
