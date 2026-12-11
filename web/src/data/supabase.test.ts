import { describe, expect, it, vi } from 'vitest';
import { fromRow, toRow, TABLE, createSupabaseStore } from './supabase';
import { emailCode, otpCode } from '../auth/backends';

vi.mock('./index', () => ({ supabase: null, auth: null, API_URL: '' }));

describe('Supabase row mapping', () => {
  it('maps camelCase documents to snake_case rows and leaves out undefined fields', () => {
    expect(toRow({ eventId: 'e1', importBatchId: undefined, agreedAmount: 5, memberIds: ['u'], group: 'family' }))
      .toEqual({ event_id: 'e1', agreed_amount: 5, member_ids: ['u'], group: 'family' });
  });
  it('maps rows back and drops nulls', () => {
    expect(fromRow({ id: 'p1', event_id: 'e1', due_on: null, sms_credits: 3, linked_event_ids: null, created_at: '2026-12-12T00:00:00+00:00' }))
      .toEqual({ id: 'p1', eventId: 'e1', smsCredits: 3, createdAt: '2026-12-12T00:00:00+00:00' });
  });
  it('round-trips every field in the domain types', () => {
    const doc = { id: 'x', eventId: 'e', payerPhone: '+255700000000', rawText: 't', recordedBy: 'u', receivedAt: 'r', checkedIn: 0, guestName: 'g', optedOut: false };
    expect(fromRow(toRow(doc))).toEqual(doc);
  });
  it('uses budget_items for budgetItems', () => {
    expect(TABLE.budgetItems).toBe('budget_items');
  });
});

describe('Supabase store calls', () => {
  function fakeClient() {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'range', 'insert', 'update', 'delete', 'upsert', 'maybeSingle']) {
      chain[m] = (...a: unknown[]) => { calls.push([m, ...a]); return chain; };
    }
    chain.then = (res: (v: unknown) => void) => res({ data: null, error: null, count: 2 });
    const sb = {
      from: (t: string) => { calls.push(['from', t]); return chain; },
      rpc: (fn: string, args: unknown) => { calls.push(['rpc', fn, args]); return Promise.resolve({ data: fn === 'claim_invites' ? 3 : [{ id: 'C', code: 'C', event_id: 'e', checked_in: 0 }], error: null }); },
    };
    return { sb, calls };
  }

  it('creates with an id and createdAt, in snake_case', async () => {
    const { sb, calls } = fakeClient();
    const s = createSupabaseStore(sb as never);
    const out = await s.create('budgetItems', { eventId: 'e', category: 'venue', description: 'Ukumbi', agreedAmount: 10, paidAmount: 0 });
    expect(out.id).toHaveLength(20);
    expect(calls[0]).toEqual(['from', 'budget_items']);
    expect(calls[1][0]).toBe('insert');
    expect(calls[1][1]).toMatchObject({ event_id: 'e', agreed_amount: 10, paid_amount: 0, id: out.id });
  });

  it('removeWhere filters by event and the snake_case field and returns the count', async () => {
    const { sb, calls } = fakeClient();
    const n = await createSupabaseStore(sb as never).removeWhere('contacts', 'e', 'importBatchId', 'b1');
    expect(n).toBe(2);
    expect(calls).toContainEqual(['eq', 'event_id', 'e']);
    expect(calls).toContainEqual(['eq', 'import_batch_id', 'b1']);
  });

  it('opens a card and claims invites through the database functions', async () => {
    const { sb, calls } = fakeClient();
    const s = createSupabaseStore(sb as never);
    expect(await s.findCardByCode('C')).toEqual({ id: 'C', code: 'C', eventId: 'e', checkedIn: 0 });
    expect(await s.claimInvites!('u', 'a@b.c')).toBe(3);
    expect(calls).toContainEqual(['rpc', 'get_card', { card_code: 'C' }]);
    expect(calls).toContainEqual(['rpc', 'claim_invites', undefined]);
  });
});

describe('Supabase auth errors', () => {
  it('map to the messages the sign-in page already has', () => {
    expect(emailCode({ code: 'invalid_credentials' })).toBe('auth/invalid-credential');
    expect(emailCode({ code: 'user_already_exists' })).toBe('auth/email-already-in-use');
    expect(emailCode({ code: 'over_email_send_rate_limit' })).toBe('auth/too-many-requests');
    expect(otpCode({ code: 'otp_expired' })).toBe('wrong_code');
    expect(otpCode({ code: 'over_sms_send_rate_limit' })).toBe('wait');
    expect(otpCode({ code: 'hook_timeout' })).toBe('send_failed');
    expect(otpCode({ name: 'AuthRetryableFetchError' })).toBe('network');
  });
});
