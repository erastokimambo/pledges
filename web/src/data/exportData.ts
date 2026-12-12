// Loads what a full export needs, using only what the person may already read (the database's access rules apply).
import { store } from './index';
import type { CollectionMap, CollectionName, EventDoc, ID } from '../domain/types';
import type { User } from '../auth/backends';
import { EVENT_LISTS, columnsOf, eventSheets, recordRows, type EventSnapshot, type Labels, type Row } from '../domain/exportData';
import { objectsToRows, type Sheet } from '../domain/xlsx';

async function readAll<K extends CollectionName>(coll: K, eventId: ID | null): Promise<CollectionMap[K][]> {
  if (store.list) return store.list(coll, eventId);
  return new Promise((resolve) => {
    let stop: (() => void) | undefined;
    let done = false;
    stop = store.subscribe(coll, eventId, (rows) => {
      if (done) return;
      done = true;
      resolve(rows);
      queueMicrotask(() => stop?.());
    });
    if (done) stop();
  });
}

export async function loadEventSnapshot(eventId: ID): Promise<EventSnapshot> {
  const event = await store.get('events', eventId);
  if (!event) throw new Error('Event not found');
  const pairs = await Promise.all(EVENT_LISTS.map(async (l) => [l, await readAll(l, eventId).catch(() => [])] as const));
  return { event, lists: Object.fromEntries(pairs.map(([l, rows]) => [l, rows as unknown as Row[]])) };
}

/** The events this person is on (owner or committee), even for staff who can read every event. */
export async function myEvents(user: User): Promise<EventDoc[]> {
  const all = await readAll('events', null);
  return all.filter((e) => e.ownerId === user.uid || (e.memberIds ?? []).includes(user.uid));
}

export interface AccountLabels extends Labels { account: string; events: string; role: string; owner: string; member: string; myCommittee: string; myActions: string }

/**
 * Everything linked to an account: who they are, the events they are on, every list of the events they own
 * (one sheet per list, with the event's name on each row), their committee records and their own actions elsewhere.
 */
export async function accountSheets(user: User, l: AccountLabels): Promise<Sheet[]> {
  const events = await myEvents(user);
  const owned = events.filter((e) => e.ownerId === user.uid);
  const helped = events.filter((e) => e.ownerId !== user.uid);
  const profile: Row = {
    id: user.uid, name: user.name, firstName: user.firstName ?? '', lastName: user.lastName ?? '',
    email: user.email, emailConfirmed: user.emailVerified, phone: user.phone,
    platformRoles: (user.platformRoles ?? []).join(', '),
  };
  const sheets: Sheet[] = [
    { name: l.account, rows: recordRows(profile, [l.field, l.value]) },
    {
      name: l.events,
      rows: objectsToRows(events.map((e) => ({ id: e.id, name: e.name, date: e.date, venue: e.venue, [l.role]: e.ownerId === user.uid ? l.owner : l.member, status: e.status, createdAt: e.createdAt }))),
    },
  ];
  const snaps = await Promise.all(owned.map((e) => loadEventSnapshot(e.id).catch(() => null)));
  for (const list of EVENT_LISTS) {
    const rows: Row[] = [];
    for (const s of snaps) if (s) for (const r of s.lists[list] ?? []) rows.push({ eventName: s.event.name, ...r });
    if (rows.length) sheets.push({ name: l.sheet(list), rows: objectsToRows(rows, columnsOf(rows, true)) });
  }
  // Events they only help on: their own committee record and what they did there.
  const mine: Row[] = [];
  const acts: Row[] = [];
  for (const e of helped) {
    const [members, audit] = await Promise.all([readAll('members', e.id).catch(() => []), readAll('audit', e.id).catch(() => [])]);
    for (const m of members) if (m.userId === user.uid) mine.push({ eventName: e.name, ...(m as unknown as Row) });
    for (const a of audit) if (a.actorId === user.uid) acts.push({ eventName: e.name, ...(a as unknown as Row) });
  }
  if (mine.length) sheets.push({ name: l.myCommittee, rows: objectsToRows(mine, columnsOf(mine, true)) });
  if (acts.length) sheets.push({ name: l.myActions, rows: objectsToRows(acts, columnsOf(acts, true)) });
  return sheets;
}

export { eventSheets };
