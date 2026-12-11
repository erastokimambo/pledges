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
  get<K extends CollectionName>(coll: K, id: ID): Promise<CollectionMap[K] | null>;
  create<K extends CollectionName>(coll: K, doc: NewDoc<CollectionMap[K]>): Promise<CollectionMap[K]>;
  createMany<K extends CollectionName>(coll: K, docs: NewDoc<CollectionMap[K]>[]): Promise<CollectionMap[K][]>;
  update<K extends CollectionName>(coll: K, id: ID, patch: Partial<CollectionMap[K]>): Promise<void>;
  remove<K extends CollectionName>(coll: K, id: ID): Promise<void>;
  removeWhere<K extends CollectionName>(coll: K, eventId: ID, field: keyof CollectionMap[K], value: unknown): Promise<number>;
  /** Public lookup for the guest card page (no sign-in). */
  findCardByCode(code: string): Promise<CollectionMap['cards'] | null>;
}

export const newId = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 20);

export const shortCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
};
