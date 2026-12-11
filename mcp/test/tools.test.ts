import { describe, expect, it } from 'vitest';
import { ADMIN, COMMITTEE, connect, memoryStore, OUTSIDER, PHONE_USER, seed } from './helpers';
import { ALL_TOOLS } from '../src/tools';

describe('tool tiers', () => {
  it('committee members do not see admin tools', async () => {
    const { client } = await connect(COMMITTEE);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain('add_contacts');
    expect(names.some((n) => n.startsWith('admin_'))).toBe(false);
  });

  it('super admins see every tool', async () => {
    const { client } = await connect(ADMIN);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names.sort()).toEqual(ALL_TOOLS.map((t) => t.name).sort());
  });

  it('an admin tool cannot be called by a committee member', async () => {
    const { call, store } = await connect(COMMITTEE);
    const r = await call('admin_add_credits', { eventId: 'ev1', sms: 1000 });
    expect(r.isError).toBe(true);
    expect(store.db.events.find((e) => e.id === 'ev1')!.smsCredits).toBe(2);
  });

  it('marks deleting tools as destructive and listing tools as read-only', async () => {
    const { client } = await connect(COMMITTEE);
    const tools = (await client.listTools()).tools;
    expect(tools.find((t) => t.name === 'remove_contact')!.annotations?.destructiveHint).toBe(true);
    expect(tools.find((t) => t.name === 'list_pledges')!.annotations?.readOnlyHint).toBe(true);
  });
});

describe('event scoping', () => {
  it('lists only events the user is on', async () => {
    const { call } = await connect(COMMITTEE);
    const ids = (await call('list_events')).data.map((e: { id: string }) => e.id).sort();
    expect(ids).toEqual(['ev1', 'evClosed']);
  });

  it('refuses another committee\'s event, for reads and writes', async () => {
    const { call, store } = await connect(COMMITTEE);
    expect((await call('list_contacts', { eventId: 'ev2' })).isError).toBe(true);
    const w = await call('add_contacts', { eventId: 'ev2', contacts: [{ name: 'X', phone: '0712000000' }] });
    expect(w.isError).toBe(true);
    expect(w.text).toMatch(/not on its committee/);
    expect(store.db.contacts.filter((c) => c.eventId === 'ev2')).toHaveLength(1);
  });

  it('refuses a document id from another event', async () => {
    const { call } = await connect(COMMITTEE);
    const r = await call('update_contact', { eventId: 'ev1', contactId: 'cx', name: 'Hacked' });
    expect(r.isError).toBe(true);
  });

  it('keeps closed events read-only for the committee', async () => {
    const { call } = await connect(COMMITTEE);
    expect((await call('get_event', { eventId: 'evClosed' })).isError).toBe(false);
    const r = await call('add_budget_item', { eventId: 'evClosed', category: 'venue', description: 'Hall', agreedAmount: 1 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/closed/);
  });

  it('super admins can see and change any event', async () => {
    const { call } = await connect(ADMIN);
    expect((await call('get_event', { eventId: 'ev2' })).data.counts.contacts).toBe(1);
    expect((await call('add_budget_item', { eventId: 'evClosed', category: 'venue', description: 'Hall', agreedAmount: 1 })).isError).toBe(false);
  });

  it('turns a security-rules refusal into a clear message', async () => {
    const store = memoryStore(seed());
    store.update = async () => { throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }); };
    const { call } = await connect(COMMITTEE, store);
    const r = await call('update_event', { eventId: 'ev1', venue: 'Elsewhere' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/security rules/);
  });
});

describe('contacts and pledges', () => {
  it('adds contacts with normalised phones, skipping bad and duplicate numbers, with pledges', async () => {
    const { call, store } = await connect(COMMITTEE);
    const r = (await call('add_contacts', {
      eventId: 'ev1',
      contacts: [
        { name: 'Peter Mollel', phone: '0714 876 756', group: 'colleagues', pledgeAmount: 50000 },
        { name: 'Copy of John', phone: '0754123456' },
        { name: 'Bad Number', phone: '12345' },
      ],
    })).data;
    expect(r.added).toEqual([expect.objectContaining({ name: 'Peter Mollel', phone: '+255714876756' })]);
    expect(r.pledgesAdded).toBe(1);
    expect(r.skipped.map((s: { reason: string }) => s.reason)).toEqual(['already a contact', 'not a valid Tanzanian number']);
    expect(store.db.pledges.find((p) => p.amount === 50000)?.eventId).toBe('ev1');
  });

  it('removes a contact with their pledges', async () => {
    const { call, store } = await connect(COMMITTEE);
    const r = (await call('remove_contact', { eventId: 'ev1', contactId: 'c1' })).data;
    expect(r.removedPledges).toBe(1);
    expect(store.db.pledges.some((p) => p.contactId === 'c1')).toBe(false);
  });
});

describe('payments', () => {
  it('records a payment against the pledge and refuses a repeated reference', async () => {
    const { call } = await connect(COMMITTEE);
    const first = await call('record_payment', { eventId: 'ev1', contactId: 'c1', amount: 40000, method: 'mpesa', reference: 'qk1' });
    expect(first.data.pledgeId).toBe('p1');
    expect((await call('record_payment', { eventId: 'ev1', contactId: 'c1', amount: 1000, method: 'mpesa', reference: 'QK1' })).isError).toBe(true);
    const pledges = (await call('list_pledges', { eventId: 'ev1' })).data.pledges;
    expect(pledges.find((p: { id: string }) => p.id === 'p1')).toMatchObject({ paid: 40000, balance: 60000, status: 'part_paid' });
  });

  it('imports pasted SMS: preview first, then matches by phone and skips repeats', async () => {
    const { call, store } = await connect(COMMITTEE);
    const text = [
      'QK12ABCDEF Confirmed. You have received Tsh50,000.00 from JOHN MUSHI 0754123456 on 3/12/26 at 2:15 PM. New M-Pesa balance is Tsh80,000.00.',
      'Umepokea TSh 100,000 kutoka kwa 255652111222 - ASHA HAMISI. Kumbukumbu: MX9988776655. Mixx by Yas.',
    ].join('\n\n');
    const preview = (await call('import_payment_sms', { eventId: 'ev1', text, dryRun: true })).data;
    expect(preview).toMatchObject({ dryRun: true, added: 0, wouldAdd: 2 });
    expect(store.db.payments).toHaveLength(0);

    const done = (await call('import_payment_sms', { eventId: 'ev1', text })).data;
    expect(done.added).toBe(2);
    expect(done.results.map((r: { matchedTo: string }) => r.matchedTo)).toEqual(['John Mushi', 'Asha Hamisi']);

    const again = (await call('import_payment_sms', { eventId: 'ev1', text })).data;
    expect(again.added).toBe(0);
  });

  it('confirms an unmatched payment by assigning a contact', async () => {
    const { call, store } = await connect(COMMITTEE);
    store.db.payments.push({ id: 'pay9', eventId: 'ev1', amount: 5000, method: 'airtel', receivedAt: '2026-12-02T00:00:00Z', status: 'unmatched', source: 'pasted_sms', recordedBy: 'u-asha', createdAt: '' });
    await call('update_payment', { eventId: 'ev1', paymentId: 'pay9', contactId: 'c2' });
    expect(store.db.payments[0]).toMatchObject({ contactId: 'c2', pledgeId: 'p2', status: 'matched' });
  });
});

describe('messages and credits', () => {
  it('queues reminders to people with a balance, skipping opted-out contacts, and spends credits', async () => {
    const { call, store } = await connect(COMMITTEE);
    const dry = (await call('queue_messages', { eventId: 'ev1', channel: 'sms', dryRun: true })).data;
    expect(dry).toMatchObject({ recipients: 2, creditsLeft: 2 });
    expect(dry.sample).toMatch(/^Habari John, tunakukumbusha ahadi yako ya Harusi ev1: uliahidi TZS 100,000/);
    expect(dry.sample).toMatch(/STOP kujiondoa$/);

    const r = (await call('queue_messages', { eventId: 'ev1', channel: 'sms' })).data;
    expect(r).toMatchObject({ queued: 2, creditsLeft: 0 });
    expect(store.db.events.find((e) => e.id === 'ev1')!.smsCredits).toBe(0);
    expect(store.db.messages.every((m) => m.status === 'queued')).toBe(true);
  });

  it('refuses when there are not enough credits', async () => {
    const { call, store } = await connect(COMMITTEE);
    const r = await call('queue_messages', { eventId: 'ev1', channel: 'whatsapp', audience: 'all' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/Not enough WhatsApp credits: 2 needed, 0 left/);
    expect(store.db.messages).toHaveLength(0);
  });
});

describe('cards and committee', () => {
  it('creates cards for contacts without one, with guest links', async () => {
    const { call, store } = await connect(COMMITTEE);
    const r = (await call('create_cards', { eventId: 'ev1', type: 'double' })).data;
    expect(r.created).toHaveLength(3);
    expect(r.created[0].link).toMatch(/^https:\/\/pledges\.test\/c\/[A-Z2-9]{8}$/);
    expect(store.db.cards.find((c) => c.contactId === 'c3')).toMatchObject({ side: 'in_laws', headcount: 2 });
    expect((await call('create_cards', { eventId: 'ev1' })).data.created).toHaveLength(0);
  });

  it('invites members and never removes the owner', async () => {
    const { call, store } = await connect(COMMITTEE);
    await call('invite_member', { eventId: 'ev1', email: 'Baraka@Example.com', name: 'Baraka', role: 'treasurer' });
    expect(store.db.members.find((m) => m.id === 'ev1_baraka@example.com')?.role).toBe('treasurer');
    expect((await call('remove_member', { eventId: 'ev1', email: 'asha@example.com' })).text).toMatch(/owner cannot be removed/);
  });

  it('creates an event with the user as owner', async () => {
    const { call, store } = await connect(OUTSIDER);
    const ev = (await call('create_event', { name: 'Send-off ya Neema', type: 'sendoff', date: '2027-03-01', venue: 'Arusha' })).data;
    expect(ev).toMatchObject({ ownerId: 'u-other', memberIds: ['u-other'], status: 'active', smsCredits: 0 });
    expect(store.db.members.find((m) => m.eventId === ev.id)?.role).toBe('owner');
  });
});

describe('phone sign-in accounts', () => {
  it('can create an event; the owner record is keyed by phone like the web app', async () => {
    const { call, store } = await connect(PHONE_USER);
    const ev = (await call('create_event', { name: 'Kitchen party', type: 'kitchen_party', date: '2027-01-10' })).data;
    expect(store.db.members.find((m) => m.eventId === ev.id)).toMatchObject({ id: `${ev.id}_+255754000111`, email: '', role: 'owner', name: 'Mama Neema' });
  });

  it('an unconfirmed account cannot create events', async () => {
    const { call } = await connect({ ...PHONE_USER, phone: '', verified: false });
    expect((await call('create_event', { name: 'X event', type: 'other', date: '2027-01-10' })).text).toMatch(/Confirm your account/);
  });
});

describe('reports and audit', () => {
  it('summarises money and records every change in the audit log', async () => {
    const { call } = await connect(COMMITTEE);
    await call('record_payment', { eventId: 'ev1', contactId: 'c2', amount: 200000 });
    const rep = (await call('event_report', { eventId: 'ev1' })).data;
    expect(rep.totals).toMatchObject({ pledged: 300000, collected: 200000, outstanding: 100000 });
    expect(rep.pledgesByStatus).toMatchObject({ pledged: 1, paid: 1 });
    const log = (await call('audit_log', { eventId: 'ev1' })).data;
    expect(log[0]).toMatchObject({ actorId: 'u-asha', action: 'mcp:record_payment' });
  });
});

describe('admin tools', () => {
  it('adds credits and closes/reopens events', async () => {
    const { call, store } = await connect(ADMIN);
    expect((await call('admin_add_credits', { eventId: 'ev2', sms: 500, note: 'M-Pesa QK9' })).data).toMatchObject({ smsCredits: 502 });
    await call('admin_set_event_status', { eventId: 'ev2', status: 'closed' });
    expect(store.db.events.find((e) => e.id === 'ev2')!.status).toBe('closed');
    expect(store.db.audit.map((a) => a.action)).toEqual(['mcp:add_credits', 'mcp:close_event']);
    expect((await call('admin_list_all_events')).data).toHaveLength(3);
  });

  it('integration keys go to the Pledges API with the authenticator code', async () => {
    const calls: unknown[] = [];
    const { call } = await connect(ADMIN, undefined, { api: async (path, init) => { calls.push({ path, ...init }); return { apiKey: '••••abcd' }; } });
    const r = await call('admin_set_integration_key', { provider: 'sms', fields: { apiKey: 'secret-abcd' }, otp: '123456' });
    expect(r.data).toEqual({ apiKey: '••••abcd' });
    expect(calls).toEqual([{ path: '/admin/integrations/sms', method: 'PUT', body: { apiKey: 'secret-abcd' }, otp: '123456' }]);
  });

  it('explains when the admin function is not reachable', async () => {
    const { call } = await connect(ADMIN);
    expect((await call('admin_list_integrations')).text).toMatch(/admin. Edge Function/);
  });
});
