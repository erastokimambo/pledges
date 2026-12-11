import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toRow, toAuthUser, COLUMNS, ORDER } from './transform.mjs';

const uid = new Map([['fbA', 'uuid-a'], ['fbB', 'uuid-b']]);

test('events: user ids mapped, unknown members dropped, camelCase to snake_case', () => {
  const { row, dropped } = toRow('events', 'ev1', {
    id: 'ev1', name: 'Harusi', ownerId: 'fbA', memberIds: ['fbA', 'fbB', 'gone'], smsCredits: 5, whatsappCredits: 0,
    status: 'active', createdAt: '2026-12-01T00:00:00.000Z', extra: 1,
  }, uid);
  assert.deepEqual(row, { id: 'ev1', name: 'Harusi', owner_id: 'uuid-a', member_ids: ['uuid-a', 'uuid-b'], sms_credits: 5, whatsapp_credits: 0, status: 'active', created_at: '2026-12-01T00:00:00.000Z' });
  assert.deepEqual(dropped, ['extra']);
});

test('Firestore timestamps become ISO strings', () => {
  const ts = { toDate: () => new Date('2026-12-02T10:00:00Z') };
  assert.equal(toRow('audit', 'a', { eventId: 'e', actorId: 'fbB', action: 'x', target: '', createdAt: ts }, uid).row.created_at, '2026-12-02T10:00:00.000Z');
});

test('cards keep their code as id; members emails lower-cased; unknown users become null', () => {
  assert.equal(toRow('cards', 'ABC', { code: 'ABC', eventId: 'e', contactId: 'c' }, uid).row.id, 'ABC');
  assert.deepEqual(toRow('members', 'e_x', { eventId: 'e', email: 'X@Y.com', userId: 'nobody', role: 'member', name: 'X' }, uid).row,
    { id: 'e_x', event_id: 'e', email: 'x@y.com', user_id: null, role: 'member', name: 'X' });
  assert.equal(toRow('budget_items', 'b', { eventId: 'e', agreedAmount: 10, paidAmount: 2, balanceDueOn: '' }, uid).row.balance_due_on, '');
});

test('unsent messages are marked failed unless asked to keep them queued', () => {
  const m = { eventId: 'e', contactId: 'c', channel: 'sms', kind: 'reminder', body: 'x', status: 'queued' };
  assert.equal(toRow('messages', 'm', m, uid).row.status, 'failed');
  assert.equal(toRow('messages', 'm', m, uid, { sendQueued: true }).row.status, 'queued');
  assert.equal(toRow('messages', 'm', { ...m, status: 'sent' }, uid).row.status, 'sent');
});

test('accounts: email confirmed state and phone kept, Firebase uid remembered', () => {
  assert.deepEqual(toAuthUser({ uid: 'u', email: 'A@B.com', emailVerified: true, displayName: 'A' }),
    { email: 'a@b.com', email_confirm: true, user_metadata: { name: 'A', firebase_uid: 'u' } });
  assert.deepEqual(toAuthUser({ uid: 'p', phoneNumber: '+255712345678' }),
    { phone: '255712345678', phone_confirm: true, user_metadata: { name: '', firebase_uid: 'p' } });
});

test('every table in the copy order has a column list', () => {
  for (const [, table] of ORDER) assert.ok(COLUMNS[table], table);
});
