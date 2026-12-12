// Core data model. Every collection is flat and linked by IDs (no deep nesting),
// so the move from Firestore to PostgreSQL later is a table-for-collection migration.

export type ID = string;

export type EventType = 'wedding' | 'sendoff' | 'kitchen_party' | 'graduation' | 'other';
/** 'closed' = archived: read-only, off the active list, can be restored by the owner or a manager. */
export type EventStatus = 'active' | 'closed';

export interface EventDoc {
  id: ID;
  name: string;
  type: EventType;
  date: string; // ISO date
  venue: string;
  /** Map link for the venue (https, e.g. Google Maps), shown on guests' cards as Directions. */
  venueUrl?: string;
  ownerId: ID;
  memberIds: ID[]; // owner + committee, used by security rules
  status: EventStatus;
  /** When it was archived, and when the owner was last reminded to archive it (3 months after the date). */
  archivedAt?: string;
  archiveRemindedAt?: string;
  linkedEventIds?: ID[];
  smsCredits: number;
  whatsappCredits: number;
  /** Plan the event is on (missing = free). Only a confirmed payment or a super admin changes it. */
  plan?: PlanId;
  planChangedAt?: string;
  /** Meetings: default video provider and the organiser's own room links. */
  videoSettings?: VideoSettings;
  /** Agreed look of the day: colours, dress code, style. Shown on the report and in Settings. */
  theme?: EventTheme;
  /** Committee roles this event added itself. */
  customRoles?: CustomRole[];
  createdAt: string;
}

export type VideoProvider = 'none' | 'meet' | 'zoom';
export interface VideoSettings { provider?: VideoProvider; zoomLink?: string; meetLink?: string }

export type PlanId = 'free' | 'event' | 'plus';

/** A payment to the platform for a plan upgrade, an SMS bundle or a card design, confirmed by a super admin. */
export interface OrderDoc {
  id: ID;
  eventId: ID;
  kind: 'plan' | 'sms' | 'design';
  plan?: 'event' | 'plus';
  sms?: number;
  /** What the committee wants on its card (card design orders only). */
  brief?: string;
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

export type Role = 'owner' | 'manager' | 'chairperson' | 'treasurer' | 'secretary' | 'member';

export interface MemberDoc {
  id: ID;
  eventId: ID;
  userId?: ID;
  /** Invites go by phone (+255…) first; email still works. One of the two is set. */
  email: string;
  phone?: string;
  name: string;
  /** The main role (owner checks use it). */
  role: Role;
  /** Every role this person holds (built-in or the event's own 'c_…' ids); missing on older rows = just `role`. */
  roles?: string[];
  createdAt: string;
}

/** All roles a member holds, main one first. */
export const memberRoles = (m: { role: Role; roles?: string[] }): string[] => (m.roles?.length ? m.roles : [m.role]);

/** A role an event made up itself, e.g. "Transport". */
export interface CustomRole { id: string; name: string; can?: string }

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
  'venue', 'catering', 'drinks', 'decoration', 'transport', 'mc', 'sound', 'photography', 'dress', 'cake', 'other',
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];
/** What a venue package covers (food = catering is part of it, so no separate caterer is needed). */
export const VENUE_INCLUDES = ['food', 'drinks', 'decoration', 'sound', 'tables', 'tent'] as const;
/** What a catering price may or may not cover. Food and serving staff usually are; the rest often costs extra. */
export const CATERING_INCLUDES = ['food', 'staff', 'drinks', 'cake', 'plates', 'tables', 'tent'] as const;

export interface BudgetItemDoc {
  id: ID;
  eventId: ID;
  /** A built-in BudgetCategory, or the event's own item name ("+ Add item"), shown as typed. */
  category: BudgetCategory | (string & {});
  description: string;
  vendor?: string;
  /** Vendor details: contact person, phone (+255…), whether that phone is on WhatsApp, area, email, notes. */
  vendorContact?: string;
  vendorPhone?: string;
  vendorWhatsapp?: boolean;
  vendorLocation?: string;
  vendorEmail?: string;
  vendorNotes?: string;
  agreedAmount: number;
  paidAmount: number; // deposit + later payments
  /** Part of paidAmount paid straight from the hosts' own pocket (groom, bride, family), not from pledges. */
  hostPaid?: number;
  /** Catering: quoted per guest; agreed = pricePerPlate × guests. */
  pricePerPlate?: number;
  guests?: number;
  /** Last day to give the caterer the final number (usually a week before); `headcountConfirmed` once given. */
  headcountDueOn?: string;
  headcountConfirmed?: boolean;
  /** What the price covers (CATERING_INCLUDES ids); the rest is charged on top. */
  includes?: string[];
  tastingOn?: string;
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
  rsvp?: 'yes' | 'no' | 'maybe' | 'pending';
  checkedIn: number;
  /** First time the guest opened the card link, and how many times it was opened. */
  openedAt?: string;
  openCount?: number;
  /** When the guest answered, and when the first person on the card came in. */
  rsvpAt?: string;
  arrivedAt?: string;
  /** The committee sent this card on WhatsApp from their own phone. */
  whatsappSharedAt?: string;
  // Copied onto the card so the public guest page needs nothing else.
  guestName?: string;
  eventName?: string;
  eventDate?: string;
  venue?: string;
  venueUrl?: string;
  createdAt: string;
}

/** A wish or message a guest left on their card page. The owner and managers can hide or delete it. */
export interface WishDoc {
  id: ID;
  eventId: ID;
  cardId: ID;
  guestName: string;
  body: string;
  hidden: boolean;
  createdAt: string;
}

export type Channel = 'sms' | 'whatsapp';
export type MessageKind = 'pledge_request' | 'reminder' | 'card' | 'thank_you' | 'acknowledgement' | 'summary' | 'archive_reminder' | 'other';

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
  /** Which gateway sent it ('beem' | 'nextsms'), set by the send job. */
  providerRef?: string;
  /** Set for messages that must go out only once per event, e.g. 'thank_you:<contactId>'. */
  dedupeKey?: string;
  /** Sent to this phone instead of the contact's (the daily summary; contactId is then '_summary'). */
  toPhone?: string;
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
  /** Zoom / Google Meet / other video-call link, if the meeting is online too. */
  videoUrl?: string;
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

export interface ThemeColor { name: string; hex: string }
export interface EventTheme {
  /** e.g. "Royal garden", "Kitenge elegance". */
  name?: string;
  colors?: ThemeColor[];
  /** e.g. "Men: black suit, gold tie. Ladies: emerald kitenge." */
  dressCode?: string;
  notes?: string;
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
  moneyIn: MoneyInDoc;
  vendorPayments: VendorPaymentDoc;
  autoMessages: AutoMessagesDoc;
  wishes: WishDoc;
}

export type ReminderMode = 'off' | 'weekly' | 'every_3_days';

/** An event's automatic messages (one per event; id = eventId). The database's hourly job and a payments trigger send them. */
export interface AutoMessagesDoc {
  id: ID;
  eventId: ID;
  reminderMode: ReminderMode;
  reminderChannel: Channel;
  reminderHour: number; // 0-23, Tanzania time
  reminderBody: string;
  lastReminderOn?: string;
  ackEnabled: boolean;
  ackChannel: Channel;
  ackBody: string;
  summaryEnabled: boolean;
  summaryChannel: Channel;
  summaryPhone: string; // +255…
  summaryHour: number;
  lastSummaryOn?: string;
  lastNote?: string;
  lastRunAt?: string;
  createdAt: string;
}

/** Where money that is not a pledge came from: the hosts (groom, bride, family) or anyone else. */
export type MoneySource = 'hosts' | 'other';

/** Money given to the event that isn't a pledge (e.g. the groom's family hands over TZS 2,000,000). */
export interface MoneyInDoc {
  id: ID;
  eventId: ID;
  amount: number;
  source: MoneySource;
  fromName: string;
  receivedOn: string; // YYYY-MM-DD
  method: PaymentMethod;
  reference?: string;
  note?: string;
  createdAt: string;
}

/** One payment to a vendor against a budget line. Recording it also raises the line's paidAmount (and hostPaid). */
export interface VendorPaymentDoc {
  id: ID;
  eventId: ID;
  budgetItemId: ID;
  amount: number;
  paidOn: string; // YYYY-MM-DD
  /** 'pledges' = out of the event's collected money; 'hosts' = the hosts paid the vendor directly. */
  source: 'pledges' | 'hosts';
  method: PaymentMethod;
  reference?: string;
  note?: string;
  createdAt: string;
}
export type CollectionName = keyof CollectionMap;
