import { describe, it, expect } from 'vitest';
import { normalizePhone, formatPhone } from './phone';
import { parseMoneySms } from './sms';
import { matchPayment, nameScore, isDuplicateReference } from './match';
import { pledgeStatus, eventTotals } from './money';
import { parseCsvText, suggestMapping, buildPreview, CONTACT_FIELDS, parseVcf } from './csv';
import type { ContactDoc, PledgeDoc, PaymentDoc } from './types';

describe('phone', () => {
  it('normalises Tanzanian formats', () => {
    expect(normalizePhone('0714 876 756')).toBe('+255714876756');
    expect(normalizePhone('+255 714-876-756')).toBe('+255714876756');
    expect(normalizePhone('255714876756')).toBe('+255714876756');
    expect(normalizePhone('714876756')).toBe('+255714876756');
    expect(normalizePhone('12345')).toBeNull();
    expect(formatPhone('+255714876756')).toBe('0714 876 756');
  });
});

describe('sms parser', () => {
  it('reads an M-Pesa style message', () => {
    const p = parseMoneySms(
      'QK12ABCDEF Confirmed. You have received Tsh50,000.00 from JOHN MUSHI 0754123456 on 3/12/26 at 2:15 PM. New M-Pesa balance is Tsh80,000.00.',
    )!;
    expect(p.amount).toBe(50000);
    expect(p.method).toBe('mpesa');
    expect(p.reference).toBe('QK12ABCDEF');
    expect(p.payerPhone).toBe('+255754123456');
    expect(p.payerName).toBe('JOHN MUSHI');
  });
  it('reads a Swahili Mixx style message', () => {
    const p = parseMoneySms('Umepokea TSh 100,000 kutoka kwa 255652111222 - ASHA HAMISI. Kumbukumbu: MX9988776655. Mixx by Yas.')!;
    expect(p.amount).toBe(100000);
    expect(p.method).toBe('mixx');
    expect(p.reference).toBe('MX9988776655');
    expect(p.payerPhone).toBe('+255652111222');
    expect(p.payerName).toBe('ASHA HAMISI');
  });
  it('returns null without an amount', () => {
    expect(parseMoneySms('hello there')).toBeNull();
  });
});

const now = '2026-12-01T00:00:00Z';
const contacts: ContactDoc[] = [
  { id: 'c1', eventId: 'e', name: 'John Mushi', phone: '+255754123456', group: 'family', createdAt: now },
  { id: 'c2', eventId: 'e', name: 'Asha Hamisi', phone: '+255652111222', group: 'friends', createdAt: now },
  { id: 'c3', eventId: 'e', name: 'Asha Juma', phone: '+255713000000', group: 'friends', createdAt: now },
];
const pledges: PledgeDoc[] = [
  { id: 'p1', eventId: 'e', contactId: 'c1', amount: 100000, pledgedOn: now, createdAt: now },
  { id: 'p2', eventId: 'e', contactId: 'c2', amount: 50000, pledgedOn: now, createdAt: now },
  { id: 'p3', eventId: 'e', contactId: 'c3', amount: 70000, pledgedOn: now, createdAt: now },
];

describe('matching', () => {
  it('matches by phone first', () => {
    const r = matchPayment({ amount: 1, payerPhone: '0754123456', payerName: 'X' }, contacts, pledges, []);
    expect(r).toMatchObject({ contactId: 'c1', pledgeId: 'p1', status: 'matched', reason: 'phone' });
  });
  it('matches exact unique name', () => {
    const r = matchPayment({ amount: 1, payerName: 'JOHN MUSHI' }, contacts, pledges, []);
    expect(r).toMatchObject({ contactId: 'c1', status: 'matched' });
  });
  it('never auto-matches on one shared word', () => {
    const r = matchPayment({ amount: 1, payerName: 'JOHN M', payerPhone: '0699000111' }, contacts, pledges, []);
    expect(r).toMatchObject({ contactId: 'c1', status: 'review' });
  });
  it('sends ambiguous name to review', () => {
    const r = matchPayment({ amount: 1, payerName: 'Asha' }, contacts, pledges, []);
    expect(r.status).toBe('review');
  });
  it('suggests by amount for review only', () => {
    const r = matchPayment({ amount: 70000 }, contacts, pledges, []);
    expect(r).toMatchObject({ pledgeId: 'p3', status: 'review', reason: 'amount' });
  });
  it('detects duplicate references', () => {
    const pay = [{ reference: 'abc123' } as PaymentDoc];
    expect(isDuplicateReference('ABC123', pay)).toBe(true);
    expect(isDuplicateReference(undefined, pay)).toBe(false);
  });
  it('scores names', () => {
    expect(nameScore('JOHN MUSHI', 'John Mushi')).toBe(1);
    expect(nameScore('John', 'Peter Mrema')).toBe(0);
  });
});

describe('money', () => {
  it('pledge status', () => {
    expect(pledgeStatus(100, 0)).toBe('pledged');
    expect(pledgeStatus(100, 40)).toBe('part_paid');
    expect(pledgeStatus(100, 100)).toBe('paid');
    expect(pledgeStatus(100, 120)).toBe('overpaid');
  });
  it('totals', () => {
    const pays = [
      { id: 'x', pledgeId: 'p1', amount: 60000, status: 'matched' },
      { id: 'y', amount: 5000, status: 'unmatched' },
    ] as PaymentDoc[];
    const t = eventTotals(pledges, pays, [
      { id: 'b', eventId: 'e', category: 'venue', description: '', agreedAmount: 150000, paidAmount: 50000, createdAt: now },
    ]);
    expect(t.pledged).toBe(220000);
    expect(t.collected).toBe(65000);
    expect(t.outstanding).toBe(160000);
    expect(t.unallocated).toBe(5000);
    expect(t.gap).toBe(65000 - 150000);
  });
});

describe('csv import', () => {
  it('maps, normalises and flags duplicates', () => {
    const f = parseCsvText('Jina,Simu,Ahadi\nJohn,0754123456,"50,000"\nAsha,0652 111 222,\nBad,123,\nJohn again,+255754123456,1000');
    const map = suggestMapping(f.headers, CONTACT_FIELDS) as Record<string, string>;
    expect(map).toMatchObject({ name: 'Jina', phone: 'Simu', amount: 'Ahadi' });
    const prev = buildPreview(f, map, CONTACT_FIELDS, new Set(['+255652111222']));
    expect(prev[0].values).toMatchObject({ name: 'John', phone: '+255754123456', amount: 50000 });
    expect(prev[1].duplicate).toBe(true);
    expect(prev[2].errors.length).toBe(1);
    expect(prev[3].duplicate).toBe(true);
  });
  it('reads vCards', () => {
    const v = parseVcf('BEGIN:VCARD\nVERSION:3.0\nFN:Mama Neema\nTEL;TYPE=CELL:0715 222 333\nEND:VCARD\n');
    expect(v.rows[0]).toEqual({ Name: 'Mama Neema', Phone: '0715 222 333' });
  });
});

describe('messageCredits', () => {
  it('counts SMS parts like the database does', async () => {
    const { messageCredits } = await import('./messages');
    expect(messageCredits('sms', 'a'.repeat(160))).toBe(1);
    expect(messageCredits('sms', 'a'.repeat(161))).toBe(2);
    expect(messageCredits('sms', 'a'.repeat(306))).toBe(2);
    expect(messageCredits('sms', 'a'.repeat(307))).toBe(3);
    expect(messageCredits('sms', '{'.repeat(80))).toBe(1);
    expect(messageCredits('sms', '{'.repeat(81))).toBe(2);
    expect(messageCredits('sms', 'Karibu 🎉')).toBe(1);
    expect(messageCredits('sms', 'ł'.repeat(134))).toBe(2);
    expect(messageCredits('sms', 'ł'.repeat(133) + '🎉')).toBe(3);
    expect(messageCredits('whatsapp', 'a'.repeat(2000))).toBe(1);
  });
});
