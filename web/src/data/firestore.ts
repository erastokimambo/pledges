import {
  collection, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, deleteDoc, where, writeBatch, limit,
  type Firestore,
} from 'firebase/firestore';
import type { Auth } from 'firebase/auth';
import type { CollectionMap, CollectionName } from '../domain/types';
import { type DataStore, newId } from './repo';

// Firestore implementation. Every collection is top-level and carries eventId,
// mirroring the tables PostgreSQL will have later.
export function createFirestoreStore(fs: Firestore, auth: Auth): DataStore {
  const now = () => new Date().toISOString();

  return {
    subscribe(coll, eventId, cb) {
      const uid = auth.currentUser?.uid ?? '__none__';
      const q =
        coll === 'events'
          ? eventId
            ? query(collection(fs, 'events'), where('__name__', '==', eventId))
            : query(collection(fs, 'events'), where('memberIds', 'array-contains', uid))
          : query(collection(fs, coll), where('eventId', '==', eventId ?? '__none__'));
      return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as CollectionMap[typeof coll])));
    },
    async get(coll, id) {
      const s = await getDoc(doc(fs, coll, id));
      return s.exists() ? ({ ...s.data(), id: s.id } as CollectionMap[typeof coll]) : null;
    },
    async create(coll, d) {
      const id = d.id ?? newId();
      const full = { ...d, id, createdAt: d.createdAt ?? now() };
      await setDoc(doc(fs, coll, id), full);
      return full as CollectionMap[typeof coll];
    },
    async createMany(coll, docs) {
      const out: CollectionMap[typeof coll][] = [];
      // Firestore batches hold at most 500 writes.
      for (let i = 0; i < docs.length; i += 450) {
        const batch = writeBatch(fs);
        for (const d of docs.slice(i, i + 450)) {
          const id = d.id ?? newId();
          const full = { ...d, id, createdAt: d.createdAt ?? now() } as CollectionMap[typeof coll];
          batch.set(doc(fs, coll, id), full);
          out.push(full);
        }
        await batch.commit();
      }
      return out;
    },
    async update(coll, id, patch) {
      await updateDoc(doc(fs, coll, id), patch as Record<string, unknown>);
    },
    async remove(coll, id) {
      await deleteDoc(doc(fs, coll, id));
    },
    async removeWhere(coll, eventId, field, value) {
      const snap = await getDocs(query(collection(fs, coll), where('eventId', '==', eventId), where(field as string, '==', value)));
      for (let i = 0; i < snap.docs.length; i += 450) {
        const batch = writeBatch(fs);
        snap.docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      return snap.size;
    },
    async findCardByCode(code) {
      const snap = await getDocs(query(collection(fs, 'cards'), where('code', '==', code), limit(1)));
      const d = snap.docs[0];
      return d ? ({ ...d.data(), id: d.id } as CollectionMap['cards']) : null;
    },
  } satisfies DataStore;
}

export type { CollectionName };
