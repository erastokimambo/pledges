// Demo store kept in the browser, so the app runs before Firebase is set up.
// Same interface as the Firestore store.

import type { CollectionMap, CollectionName, ID } from '../domain/types';
import { type DataStore, type NewDoc, newId, queueMessagesLocally } from './repo';
import { seedDemo } from './seed';

const KEY = 'epp-demo-v1';
type DB = { [K in CollectionName]: CollectionMap[K][] };

const empty = (): DB => ({
  events: [], members: [], contacts: [], pledges: [], payments: [], budgetItems: [], cards: [], messages: [], audit: [],
});

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...empty(), ...JSON.parse(raw) };
  } catch { /* storage unavailable */ }
  const db = seedDemo(empty());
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
    async rsvp(code, answer) {
      db = { ...db, cards: rows('cards').map((c) => (c.code === code ? { ...c, rsvp: answer } : c)) };
      emit();
    },
    async checkIn(op) {
      const card = rows('cards').find((c) => c.code === op.code);
      if (!card) return { status: 'unknown' as const };
      const log = checkInLog();
      if (log[op.id]) return { status: 'repeat' as const, cardId: card.id, guestName: card.guestName, headcount: card.headcount, checkedIn: card.checkedIn };
      log[op.id] = { cardId: card.id, people: op.people };
      saveCheckInLog(log);
      const checkedIn = card.checkedIn + op.people;
      db = { ...db, cards: rows('cards').map((c) => (c.id === card.id ? { ...c, checkedIn } : c)) };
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
      db = { ...db, cards: rows('cards').map((c) => (c.id === card.id ? { ...c, checkedIn } : c)) };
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
    async queueMessages(eventId, channel, kind, items) {
      return queueMessagesLocally(this, eventId, channel, kind, items);
    },
  } satisfies DataStore;
}

export type { NewDoc };
