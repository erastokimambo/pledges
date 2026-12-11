// The single data-access layer. Pages and hooks talk only to this interface.
// Moving from Firestore to PostgreSQL later means writing one new implementation of it.

import type { CollectionMap, CollectionName, ID } from '../domain/types';

export type Unsubscribe = () => void;
export type NewDoc<T> = Omit<T, 'id' | 'createdAt'> & { id?: ID; createdAt?: string };

export interface DataStore {
  /** Live list of one collection, scoped to an event (or all events the user can see when eventId is null). */
  subscribe<K extends CollectionName>(
    coll: K,
    eventId: ID | null,
    cb: (rows: CollectionMap[K][]) => void,
  ): Unsubscribe;
  /** One-off read of what subscribe() would deliver first (optional; avoids opening a live channel). */
  list?<K extends CollectionName>(coll: K, eventId: ID | null): Promise<CollectionMap[K][]>;
  get<K extends CollectionName>(coll: K, id: ID): Promise<CollectionMap[K] | null>;
  create<K extends CollectionName>(coll: K, doc: NewDoc<CollectionMap[K]>): Promise<CollectionMap[K]>;
  createMany<K extends CollectionName>(coll: K, docs: NewDoc<CollectionMap[K]>[]): Promise<CollectionMap[K][]>;
  update<K extends CollectionName>(coll: K, id: ID, patch: Partial<CollectionMap[K]>): Promise<void>;
  remove<K extends CollectionName>(coll: K, id: ID): Promise<void>;
  removeWhere<K extends CollectionName>(coll: K, eventId: ID, field: keyof CollectionMap[K], value: unknown): Promise<number>;
  /** Public lookup for the guest card page (no sign-in). The card's document id is its code. */
  findCardByCode(code: string): Promise<CollectionMap['cards'] | null>;
  /** Public RSVP from the guest card page. */
  rsvp(code: string, answer: 'yes' | 'no'): Promise<void>;
  /** Site-wide settings such as public pricing: anyone can read, only super admins can write. */
  getSetting?<T>(key: string): Promise<T | null>;
  setSetting?<T extends object>(key: string, value: T): Promise<void>;
  /** Join events this verified email was invited to (committee invites). */
  claimInvites?(uid: string, email: string): Promise<number>;
  /** Venue check-in of one scan. Replaying the same op id counts nothing (offline phones replay their queue). */
  checkIn?(op: { id: ID; code: string; people: number; at: string }): Promise<CheckInResult>;
  /** Takes back one scan. Returns the card's new total, or null when the op id is unknown. */
  undoCheckIn?(opId: ID): Promise<number | null>;
}

export interface CheckInResult {
  status: 'ok' | 'repeat' | 'over' | 'unknown';
  cardId?: ID;
  guestName?: string;
  headcount?: number;
  checkedIn?: number;
}

/** Committee member documents are keyed by event and email, so an invite can be found and claimed. */
export const memberId = (eventId: string, email: string) => `${eventId}_${email.toLowerCase()}`;

export const newId = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 20);

export const shortCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
};
