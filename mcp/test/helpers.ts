import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { DataStore } from '../../web/src/data/repo';
import { newId, queueMessagesLocally } from '../../web/src/data/repo';
import type { CollectionMap, CollectionName, EventDoc } from '../../web/src/domain/types';
import type { Ctx, McpUser } from '../src/context';
import { buildServer } from '../src/server';

type DB = { [K in CollectionName]: CollectionMap[K][] };

/** In-memory DataStore with the same interface as the Firestore one. */
export function memoryStore(db: DB = emptyDb()): DataStore & { db: DB } {
  const rows = <K extends CollectionName>(c: K) => db[c] as CollectionMap[K][];
  const now = () => new Date().toISOString();
  return {
    db,
    subscribe(coll, eventId, cb) {
      const r = rows(coll).filter((x) => eventId === null || (coll === 'events' ? x.id === eventId : (x as { eventId?: string }).eventId === eventId));
      cb(structuredClone(r));
      return () => undefined;
    },
    async get(coll, id) { return structuredClone(rows(coll).find((r) => r.id === id) ?? null); },
    async create(coll, d) {
      const full = { ...d, id: d.id ?? newId(), createdAt: d.createdAt ?? now() } as CollectionMap[typeof coll];
      rows(coll).push(full);
      return structuredClone(full);
    },
    async createMany(coll, docs) { const out = []; for (const d of docs) out.push(await this.create(coll, d)); return out; },
    async update(coll, id, patch) {
      const r = rows(coll).find((x) => x.id === id);
      if (!r) throw Object.assign(new Error('not found'), { code: 'not-found' });
      Object.assign(r, patch);
    },
    async remove(coll, id) { (db[coll] as { id: string }[]) = rows(coll).filter((r) => r.id !== id); },
    async removeWhere(coll, eventId, field, value) {
      const before = rows(coll).length;
      (db[coll] as unknown[]) = rows(coll).filter((r) => !((r as { eventId?: string }).eventId === eventId && (r as unknown as Record<string, unknown>)[field as string] === value));
      return before - rows(coll).length;
    },
    async findCardByCode(code) { return rows('cards').find((c) => c.code === code) ?? null; },
    async rsvp() { /* not used */ },
    async queueMessages(eventId, channel, kind, items) { return queueMessagesLocally(this, eventId, channel, kind, items); },
  };
}

export const emptyDb = (): DB => ({ events: [], members: [], contacts: [], pledges: [], payments: [], budgetItems: [], cards: [], messages: [], audit: [], orders: [], meetings: [], thankYouPlans: [], moneyIn: [], vendorPayments: [], autoMessages: [], wishes: [] });

export const COMMITTEE: McpUser = { uid: 'u-asha', email: 'asha@example.com', phone: '', name: 'Asha', emailVerified: true, verified: true, superAdmin: false };
export const OUTSIDER: McpUser = { uid: 'u-other', email: 'other@example.com', phone: '', name: 'Other', emailVerified: true, verified: true, superAdmin: false };
export const PHONE_USER: McpUser = { uid: 'u-phone', email: '', phone: '+255754000111', name: 'Mama Neema', emailVerified: false, verified: true, superAdmin: false };
export const ADMIN: McpUser = { uid: 'u-admin', email: 'mifumoupdates@gmail.com', phone: '', name: 'Admin', emailVerified: true, verified: true, superAdmin: true };

export function seed(): DB {
  const db = emptyDb();
  const ev = (id: string, memberIds: string[], extra: Partial<EventDoc> = {}): EventDoc => ({
    id, name: `Harusi ${id}`, type: 'wedding', date: '2027-02-14', venue: 'Diamond Jubilee Hall', ownerId: memberIds[0], memberIds,
    status: 'active', smsCredits: 2, whatsappCredits: 0, createdAt: '2026-12-01T00:00:00Z', ...extra,
  });
  db.events.push(ev('ev1', ['u-asha']), ev('ev2', ['u-other']), ev('evClosed', ['u-asha'], { status: 'closed' }));
  db.members.push({ id: 'ev1_asha@example.com', eventId: 'ev1', userId: 'u-asha', email: 'asha@example.com', name: 'Asha', role: 'owner', createdAt: '' });
  db.contacts.push(
    { id: 'c1', eventId: 'ev1', name: 'John Mushi', phone: '+255754123456', group: 'family', createdAt: '' },
    { id: 'c2', eventId: 'ev1', name: 'Asha Hamisi', phone: '+255652111222', group: 'friends', createdAt: '' },
    { id: 'c3', eventId: 'ev1', name: 'Neema Juma', phone: '+255713000111', group: 'in_laws', optedOut: true, createdAt: '' },
    { id: 'cx', eventId: 'ev2', name: 'Secret Guest', phone: '+255713999999', group: 'other', createdAt: '' },
  );
  db.pledges.push(
    { id: 'p1', eventId: 'ev1', contactId: 'c1', amount: 100000, pledgedOn: '2026-12-01', createdAt: '' },
    { id: 'p2', eventId: 'ev1', contactId: 'c2', amount: 200000, pledgedOn: '2026-12-01', createdAt: '' },
  );
  return db;
}

export async function connect(user: McpUser, store = memoryStore(seed()), extra: Partial<Ctx> = {}) {
  const ctx: Ctx = { store, user, appUrl: 'https://pledges.test', ...extra };
  const server = buildServer(ctx);
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { type: string; text: string }[])[0]?.text ?? '';
    return { isError: !!r.isError, text, data: r.isError ? undefined : JSON.parse(text) };
  };
  return { client, call, store, ctx };
}
