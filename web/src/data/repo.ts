// The single data-access layer. Pages and hooks talk only to this interface.
// Moving from Firestore to PostgreSQL later means writing one new implementation of it.

import type { Channel, CollectionMap, CollectionName, ID, MessageKind, PaymentMethod, PlanId } from '../domain/types';
import { NotEnoughCredits, messageCredits } from '../domain/messages';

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
  /** The guest card page opening a card: like findCardByCode, but records that the guest opened it. */
  openCard?(code: string): Promise<CollectionMap['cards'] | null>;
  /** Public RSVP from the guest card page. */
  rsvp(code: string, answer: 'yes' | 'no' | 'maybe'): Promise<void>;
  /** Queue a test of the daily summary to the event's chosen phone now. Returns the text. */
  sendSummaryNow?(eventId: ID): Promise<string>;
  /** Site-wide settings such as public pricing: anyone can read, only super admins can write. */
  getSetting?<T>(key: string): Promise<T | null>;
  setSetting?<T extends object>(key: string, value: T): Promise<void>;
  /**
   * Queues messages for an event and spends its credits, all or nothing (see messageCredits).
   * Throws NotEnoughCredits when the event cannot afford them. Returns the credits spent.
   */
  queueMessages(eventId: ID, channel: Channel, kind: MessageKind, items: { contactId: ID; body: string }[]): Promise<number>;
  /** Join events this verified email was invited to (committee invites). */
  claimInvites?(uid: string, email: string): Promise<number>;
  /** Venue check-in of one scan. Replaying the same op id counts nothing (offline phones replay their queue). */
  checkIn?(op: { id: ID; code: string; people: number; at: string }): Promise<CheckInResult>;
  /** Takes back one scan. Returns the card's new total, or null when the op id is unknown. */
  undoCheckIn?(opId: ID): Promise<number | null>;
  /** Queue the event's thank-yous now (committee "Send now"). Each person is thanked once; credits are spent. */
  sendThankYousNow?(eventId: ID): Promise<{ queued: number; status: 'waiting' | 'no_credits' | 'done'; note: string }>;

  // Plans and payments to the platform. Not on the retiring Firestore backend; the UI hides them there.
  /** Committee: record a payment to the platform's Lipa number for an upgrade, SMS bundle or card design. */
  requestOrder?(o: OrderRequest): Promise<CollectionMap['orders']>;
  /** Super admin: every order, newest first (pending ones when onlyPending). */
  listOrders?(onlyPending?: boolean): Promise<CollectionMap['orders'][]>;
  /** Super admin: money arrived (upgrades the plan or adds SMS) or did not. */
  decideOrder?(id: ID, decision: 'paid' | 'rejected', note?: string): Promise<void>;
  /** Super admin: put an event on a plan by hand. */
  setEventPlan?(eventId: ID, plan: PlanId): Promise<void>;
  // ---- Data rights (PDPA). Deleting needs a fresh 6-digit code first (auth confirmCode); the server checks it.
  /** When my account will be erased, or null when no deletion is pending. */
  accountDeletion?(): Promise<{ purgeAfter: string; requestedAt: string } | null>;
  /** Close my account now; erased after 30 days unless cancelled. Returns the erase date. */
  requestAccountDeletion?(reason: string): Promise<string>;
  cancelAccountDeletion?(): Promise<void>;
  /** The owner deletes an event and everything in it, for good. */
  deleteEvent?(eventId: ID): Promise<void>;
  /** A guest removes their name, number and messages from one event, from their card link. */
  forgetGuest?(code: string): Promise<boolean>;
  // ---- Event lifetime: archive 3 months after the day (owner or manager, never automatic).
  archiveEvent?(eventId: ID): Promise<void>;
  restoreEvent?(eventId: ID): Promise<void>;
  // ---- Guests' wishes from their card page (no sign-in). Errors: empty_wish, wish_too_long, event_archived, too_many_wishes.
  leaveWish?(code: string, message: string): Promise<string>;
  /** The wishes this card's guest left, newest first. */
  cardWishes?(code: string): Promise<{ id: ID; body: string; createdAt: string }[]>;
}

export interface CheckInResult {
  status: 'ok' | 'repeat' | 'over' | 'unknown';
  cardId?: ID;
  guestName?: string;
  headcount?: number;
  checkedIn?: number;
}

export interface OrderRequest {
  eventId: ID;
  kind: 'plan' | 'sms' | 'design';
  plan?: 'event' | 'plus';
  sms?: number;
  /** Card design orders: what the card should look like. */
  brief?: string;
  method: PaymentMethod;
  payerPhone: string;
  reference: string;
}

/** Committee member documents are keyed by event and email, so an invite can be found and claimed. */
/** Member row id: "<eventId>_<email>" for an email invite, "<eventId>_<+phone>" for a phone one (the database checks this). */
export const memberId = (eventId: string, emailOrPhone: string) => `${eventId}_${emailOrPhone.toLowerCase()}`;

export const newId = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 20);

export const shortCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
};

/**
 * queueMessages for stores without a server (demo and the retiring Firestore store): checks and spends
 * credits in the browser. The Supabase store does the same in one database transaction instead.
 */
export async function queueMessagesLocally(
  store: Pick<DataStore, 'get' | 'createMany' | 'update'>,
  eventId: ID, channel: Channel, kind: MessageKind, items: { contactId: ID; body: string }[],
): Promise<number> {
  const ev = await store.get('events', eventId);
  if (!ev) throw new Error('Event not found');
  const left = channel === 'sms' ? ev.smsCredits : ev.whatsappCredits;
  const docs = items.map((i) => ({ eventId, contactId: i.contactId, channel, kind, body: i.body, status: 'queued' as const }));
  const needed = docs.reduce((n, d) => n + messageCredits(channel, d.body), 0);
  if (needed > left) throw new NotEnoughCredits(channel, needed, left);
  if (!needed) return 0;
  await store.createMany('messages', docs);
  await store.update('events', eventId, channel === 'sms' ? { smsCredits: left - needed } : { whatsappCredits: left - needed });
  return needed;
}
