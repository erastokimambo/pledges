// Core data model. Every collection is flat and linked by IDs (no deep nesting),
// so the move from Firestore to PostgreSQL later is a table-for-collection migration.

export type ID = string;

export type EventType = 'wedding' | 'sendoff' | 'kitchen_party' | 'graduation' | 'other';
export type EventStatus = 'active' | 'closed';

export interface EventDoc {
  id: ID;
  name: string;
  type: EventType;
  date: string; // ISO date
  venue: string;
  ownerId: ID;
  memberIds: ID[]; // owner + committee, used by security rules
  status: EventStatus;
  linkedEventIds?: ID[];
  smsCredits: number;
  whatsappCredits: number;
  /** Plan the event is on (missing = free). Only a confirmed payment or a super admin changes it. */
  plan?: PlanId;
  planChangedAt?: string;
  createdAt: string;
}

export type PlanId = 'free' | 'event' | 'plus';

/** A payment to the platform for a plan upgrade or an SMS bundle, confirmed by a super admin. */
export interface OrderDoc {
  id: ID;
  eventId: ID;
  kind: 'plan' | 'sms';
  plan?: 'event' | 'plus';
  sms?: number;
  /** TZS, worked out by the database from the saved pricing. */
  amount: number;
  method: PaymentMethod;
  payerPhone: string;
  /** Transaction reference from the mobile-money SMS. */
  reference: string;
  status: 'pending' | 'paid' | 'rejected';
  requestedBy?: ID;
  decidedBy?: ID;
  decidedAt?: string;
  note?: string;
  createdAt: string;
}

export type Role = 'owner' | 'chairperson' | 'treasurer' | 'secretary' | 'member';

export interface MemberDoc {
  id: ID;
  eventId: ID;
  userId?: ID;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export const CONTACT_GROUPS = ['family', 'friends', 'colleagues', 'church', 'in_laws', 'other'] as const;
export type ContactGroup = (typeof CONTACT_GROUPS)[number];

export interface ContactDoc {
  id: ID;
  eventId: ID;
  name: string;
  phone: string; // normalised +255XXXXXXXXX
  group: ContactGroup;
  notes?: string;
  importBatchId?: ID;
  optedOut?: boolean;
  createdAt: string;
}

export interface PledgeDoc {
  id: ID;
  eventId: ID;
  contactId: ID;
  amount: number; // TZS, whole shillings
  pledgedOn: string;
  dueOn?: string;
  importBatchId?: ID;
  createdAt: string;
}

export type PaymentMethod = 'mpesa' | 'mixx' | 'airtel' | 'halopesa' | 'bank' | 'cash' | 'other';
export type PaymentStatus = 'matched' | 'review' | 'unmatched';

export interface PaymentDoc {
  id: ID;
  eventId: ID;
  pledgeId?: ID;
  contactId?: ID;
  amount: number;
  method: PaymentMethod;
  reference?: string; // provider transaction id; never counted twice
  payerName?: string;
  payerPhone?: string;
  receivedAt: string;
  status: PaymentStatus;
  source: 'manual' | 'cash' | 'pasted_sms' | 'companion_app' | 'bank_statement';
  rawText?: string;
  recordedBy: ID;
  createdAt: string;
}

export const BUDGET_CATEGORIES = [
  'venue', 'catering', 'decoration', 'transport', 'mc', 'sound', 'photography', 'dress', 'cake', 'other',
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export interface BudgetItemDoc {
  id: ID;
  eventId: ID;
  category: BudgetCategory;
  description: string;
  vendor?: string;
  agreedAmount: number;
  paidAmount: number; // deposit + later payments
  balanceDueOn?: string;
  importBatchId?: ID;
  createdAt: string;
}

export type CardType = 'single' | 'double' | 'family';

export interface CardDoc {
  id: ID;
  eventId: ID;
  contactId: ID;
  type: CardType;
  headcount: number;
  code: string; // short, unguessable code used in the QR and short link
  side?: 'ours' | 'in_laws';
  rsvp?: 'yes' | 'no' | 'pending';
  checkedIn: number;
  // Copied onto the card so the public guest page needs nothing else.
  guestName?: string;
  eventName?: string;
  eventDate?: string;
  venue?: string;
  createdAt: string;
}

export type Channel = 'sms' | 'whatsapp';
export type MessageKind = 'pledge_request' | 'reminder' | 'card' | 'thank_you' | 'other';

export interface MessageDoc {
  id: ID;
  eventId: ID;
  contactId: ID;
  channel: Channel;
  kind: MessageKind;
  body: string;
  status: 'queued' | 'sending' | 'sent' | 'failed';
  /** Credits this message cost (refunded if it fails). Set by the server. */
  credits?: number;
  error?: string;
  sentAt?: string;
  /** Set for messages that must go out only once per event, e.g. 'thank_you:<contactId>'. */
  dedupeKey?: string;
  createdAt: string;
}

export interface AuditDoc {
  id: ID;
  eventId: ID;
  actorId: ID;
  action: string;
  target: string;
  createdAt: string;
}

export type MeetingStatus = 'scheduled' | 'held' | 'cancelled';

export interface MeetingAction {
  id: ID;
  text: string;
  ownerId?: ID; // members.id
  due?: string; // YYYY-MM-DD
  done: boolean;
}

/** A committee meeting (kikao): when and where, agenda, minutes, who came, and what was agreed. */
export interface MeetingDoc {
  id: ID;
  eventId: ID;
  title: string;
  startsAt: string; // ISO date-time
  place: string;
  agenda: string;
  minutes: string;
  status: MeetingStatus;
  attendeeIds: ID[]; // members.id
  actions: MeetingAction[];
  createdBy?: ID;
  createdAt: string;
}

/** When and how an event thanks its contributors (and, optionally, guests who came). One per event; id = eventId. */
export interface ThankYouPlanDoc {
  id: ID;
  eventId: ID;
  enabled: boolean;
  channel: Channel;
  sendOn?: string; // YYYY-MM-DD; absent = the day after the event
  sendHour: number; // 0-23, Tanzania time
  includePaid: boolean;
  includeGuests: boolean;
  body: string;
  status: 'waiting' | 'no_credits' | 'done';
  queued: number; // thank-yous queued so far
  lastRunAt?: string;
  lastNote?: string;
  createdAt: string;
}

export interface CollectionMap {
  events: EventDoc;
  members: MemberDoc;
  contacts: ContactDoc;
  pledges: PledgeDoc;
  payments: PaymentDoc;
  budgetItems: BudgetItemDoc;
  cards: CardDoc;
  messages: MessageDoc;
  audit: AuditDoc;
  orders: OrderDoc;
  meetings: MeetingDoc;
  thankYouPlans: ThankYouPlanDoc;
}
export type CollectionName = keyof CollectionMap;
