import {
  increment,
  collection, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, deleteDoc, where, writeBatch, limit,
  arrayUnion, type Firestore,
} from 'firebase/firestore';
import type { Auth } from 'firebase/auth';
import type { CollectionMap, CollectionName } from '../domain/types';
import { type DataStore, newId, queueMessagesLocally } from './repo';
import { isSuperAdminEmail } from '../auth/admins';

// Firestore implementation. Every collection is top-level and carries eventId,
// mirroring the tables PostgreSQL will have later.
export function createFirestoreStore(fs: Firestore, auth: Auth): DataStore {
  const now = () => new Date().toISOString();

  return {
    subscribe(coll, eventId, cb) {
      const uid = auth.currentUser?.uid ?? '__none__';
      const admin = !!auth.currentUser?.emailVerified && isSuperAdminEmail(auth.currentUser.email ?? '');
      const onErr = (e: Error) => { console.warn(`[pledges] ${coll}:`, e.message); cb([]); };
      if (coll === 'events' && eventId) {
        // A single event is read as a document, which the security rules can check directly.
        return onSnapshot(doc(fs, 'events', eventId), (d) => cb(d.exists() ? [{ ...d.data(), id: d.id } as CollectionMap[typeof coll]] : []), onErr);
      }
      const q =
        coll === 'events'
          ? admin
            ? query(collection(fs, 'events'))
            : query(collection(fs, 'events'), where('memberIds', 'array-contains', uid))
          : query(collection(fs, coll), where('eventId', '==', eventId ?? '__none__'));
      return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as CollectionMap[typeof coll])), onErr);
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
      const s = await getDoc(doc(fs, 'cards', code));
      return s.exists() ? ({ ...s.data(), id: s.id } as CollectionMap['cards']) : null;
    },
    async rsvp(code, answer) {
      await updateDoc(doc(fs, 'cards', code), { rsvp: answer });
    },
    async getSetting<T>(key: string) {
      const s = await getDoc(doc(fs, 'settings', key));
      return s.exists() ? (s.data() as T) : null;
    },
    async setSetting(key, value) {
      await setDoc(doc(fs, 'settings', key), { ...value, updatedAt: now() });
    },
    // Firebase is being retired: check-in here is a plain counter with no replay protection or undo.
    async checkIn(op) {
      const ref = doc(fs, 'cards', op.code);
      const s = await getDoc(ref);
      if (!s.exists()) return { status: 'unknown' as const };
      await updateDoc(ref, { checkedIn: increment(op.people) });
      const card = s.data() as CollectionMap['cards'];
      const checkedIn = (card.checkedIn ?? 0) + op.people;
      return { status: checkedIn > card.headcount ? 'over' as const : 'ok' as const, cardId: s.id, guestName: card.guestName, headcount: card.headcount, checkedIn };
    },
    async undoCheckIn() {
      return null;
    },
    async claimInvites(uid, email) {
      if (!email) return 0; // phone invites are Supabase only
      const snap = await getDocs(query(collection(fs, 'members'), where('email', '==', email.toLowerCase()), limit(50)));
      let n = 0;
      for (const m of snap.docs) {
        if (m.get('userId')) continue;
        await updateDoc(m.ref, { userId: uid });
        await updateDoc(doc(fs, 'events', m.get('eventId')), { memberIds: arrayUnion(uid) });
        n++;
      }
      return n;
    },
    async queueMessages(eventId, channel, kind, items) {
      return queueMessagesLocally(this, eventId, channel, kind, items);
    },
  } satisfies DataStore;
}

export type { CollectionName };
