import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendQueued } from './jobs.js';

// Minimal in-memory stand-in for the Firestore calls the job makes.
function fakeDb(docs) {
  const store = new Map(Object.entries(docs).map(([p, d]) => [p, { ...d }]));
  const ref = (path) => ({
    path,
    get: async () => snap(path),
    update: async (patch) => { store.set(path, { ...store.get(path), ...patch }); },
  });
  const snap = (path) => ({ ref: ref(path), get: (k) => store.get(path)?.[k] });
  return {
    store,
    doc: ref,
    collection: (name) => ({
      where: (field, _op, value) => ({
        limit: () => ({
          get: async () => ({
            docs: [...store.keys()].filter((p) => p.startsWith(`${name}/`) && store.get(p)[field] === value).map(snap),
          }),
        }),
      }),
    }),
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.path), update: (r, patch) => r.update(patch) }),
  };
}

const base = {
  'contacts/c1': { phone: '+255700000001' },
  'contacts/c2': { phone: '+255700000002', optedOut: true },
};

test('sends queued SMS, skips opted-out contacts', async () => {
  const db = fakeDb({ ...base,
    'messages/m1': { status: 'queued', channel: 'sms', contactId: 'c1', body: 'Karibu' },
    'messages/m2': { status: 'queued', channel: 'sms', contactId: 'c2', body: 'Karibu' },
  });
  const calls = [];
  const out = await sendQueued({ db, providers: { sms: async (_s, m) => calls.push(m) }, settingsFor: async () => ({ apiKey: 'k', secretKey: 's' }) });
  assert.deepEqual(out, { sent: 1, failed: 1, waiting: 0 });
  assert.deepEqual(calls, [{ phone: '+255700000001', body: 'Karibu' }]);
  assert.equal(db.store.get('messages/m1').status, 'sent');
  assert.equal(db.store.get('messages/m2').error, 'opted out');
});

test('messages stay queued while a channel has no keys', async () => {
  const db = fakeDb({ ...base, 'messages/m1': { status: 'queued', channel: 'whatsapp', contactId: 'c1', body: 'Hi' } });
  const out = await sendQueued({ db, providers: { whatsapp: async () => assert.fail('should not send') }, settingsFor: async () => ({}) });
  assert.deepEqual(out, { sent: 0, failed: 0, waiting: 1 });
  assert.equal(db.store.get('messages/m1').status, 'queued');
});

test('a provider error marks the message failed with the reason', async () => {
  const db = fakeDb({ ...base, 'messages/m1': { status: 'queued', channel: 'sms', contactId: 'c1', body: 'x' } });
  const out = await sendQueued({ db, providers: { sms: async () => { throw new Error('SMS gateway 401'); } }, settingsFor: async () => ({ apiKey: 'k', secretKey: 's' }) });
  assert.deepEqual(out, { sent: 0, failed: 1, waiting: 0 });
  assert.equal(db.store.get('messages/m1').error, 'SMS gateway 401');
});

test('a message already claimed by another run is not sent twice', async () => {
  const db = fakeDb({ ...base, 'messages/m1': { status: 'queued', channel: 'sms', contactId: 'c1', body: 'x' } });
  db.runTransaction = async () => false; // another run claimed it first
  let n = 0;
  const out = await sendQueued({ db, providers: { sms: async () => n++ }, settingsFor: async () => ({ apiKey: 'k', secretKey: 's' }) });
  assert.equal(n, 0);
  assert.deepEqual(out, { sent: 0, failed: 0, waiting: 0 });
});
