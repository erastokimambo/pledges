// Pure transforms from Firestore documents to Supabase rows (no I/O, so they can be tested).

/** Columns of each table in supabase/migrations/20261212000000_core.sql. Other fields are dropped (and reported). */
export const COLUMNS = {
  events: ['id', 'name', 'type', 'date', 'venue', 'owner_id', 'member_ids', 'status', 'linked_event_ids', 'sms_credits', 'whatsapp_credits', 'created_at'],
  members: ['id', 'event_id', 'user_id', 'email', 'name', 'role', 'created_at'],
  contacts: ['id', 'event_id', 'name', 'phone', 'group', 'notes', 'import_batch_id', 'opted_out', 'created_at'],
  pledges: ['id', 'event_id', 'contact_id', 'amount', 'pledged_on', 'due_on', 'import_batch_id', 'created_at'],
  payments: ['id', 'event_id', 'pledge_id', 'contact_id', 'amount', 'method', 'reference', 'payer_name', 'payer_phone', 'received_at', 'status', 'source', 'raw_text', 'recorded_by', 'created_at'],
  budget_items: ['id', 'event_id', 'category', 'description', 'vendor', 'agreed_amount', 'paid_amount', 'balance_due_on', 'import_batch_id', 'created_at'],
  cards: ['id', 'event_id', 'contact_id', 'type', 'headcount', 'code', 'side', 'rsvp', 'checked_in', 'guest_name', 'event_name', 'event_date', 'venue', 'created_at'],
  messages: ['id', 'event_id', 'contact_id', 'channel', 'kind', 'body', 'status', 'error', 'sent_at', 'created_at'],
  audit: ['id', 'event_id', 'actor_id', 'action', 'target', 'created_at'],
};

/** Firestore collection -> table, in the order rows must be inserted (events first, for the foreign keys). */
export const ORDER = [
  ['events', 'events'], ['members', 'members'], ['contacts', 'contacts'], ['pledges', 'pledges'], ['payments', 'payments'],
  ['budgetItems', 'budget_items'], ['cards', 'cards'], ['messages', 'messages'], ['audit', 'audit'],
];

/** Columns that hold account ids (Firebase uid -> Supabase uuid). */
const USER_COLUMNS = { events: ['owner_id'], members: ['user_id'], payments: ['recorded_by'], audit: ['actor_id'] };

const snake = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

/** Firestore Timestamp / Date / string -> ISO string. */
export function iso(v) {
  if (v == null) return v;
  if (typeof v === 'string') return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v.toDate === 'function') return v.toDate().toISOString();
  return v;
}

/**
 * One Firestore document -> one row.
 * uidMap: Firebase uid -> Supabase user id. Unknown user ids become null (or are dropped from member_ids).
 * Returns { row, dropped } where dropped lists fields that have no column.
 */
export function toRow(table, id, doc, uidMap, opts = {}) {
  const cols = COLUMNS[table];
  const row = {};
  const dropped = [];
  for (const [k, v] of Object.entries(doc)) {
    const c = snake(k);
    if (!cols.includes(c)) { dropped.push(k); continue; }
    if (v === undefined) continue;
    row[c] = ['created_at', 'sent_at'].includes(c) ? iso(v) : v;
  }
  row.id = table === 'cards' ? (doc.code ?? id) : id;
  if (table === 'cards') row.code = row.id;
  for (const c of USER_COLUMNS[table] ?? []) if (c in row) row[c] = row[c] == null ? null : uidMap.get(row[c]) ?? null;
  if (table === 'events') {
    row.member_ids = [...new Set((doc.memberIds ?? []).map((u) => uidMap.get(u)).filter(Boolean))];
    if (!row.owner_id && row.member_ids[0]) row.owner_id = row.member_ids[0];
  }
  if (table === 'members' && row.email) row.email = String(row.email).toLowerCase();
  // Old queued messages would otherwise go out late, by surprise, once the new send job runs.
  if (table === 'messages' && ['queued', 'sending'].includes(row.status) && !opts.sendQueued) {
    row.status = 'failed';
    row.error = 'Not sent before the move to Supabase';
  }
  return { row, dropped };
}

/** Firebase Auth user -> the attributes for Supabase's admin createUser. */
export function toAuthUser(u) {
  const out = { user_metadata: { name: u.displayName ?? '', firebase_uid: u.uid } };
  if (u.email) { out.email = u.email.toLowerCase(); out.email_confirm = !!u.emailVerified; }
  if (u.phoneNumber) { out.phone = u.phoneNumber.replace(/^\+/, ''); out.phone_confirm = true; }
  return out;
}
