import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { columnsOf, contributorLines, csvZip, eventSheets, fileSlug, printableHtml, type EventSnapshot, type PrintLabels } from './exportData';
import { parseXlsx, readXlsxSheets, writeXlsx } from './xlsx';
import type { ContactDoc, EventDoc, PaymentDoc, PledgeDoc } from './types';

const event = { id: 'ev1', name: 'Harusi ya Neema & Juma', date: '2027-01-15', venue: 'Mlimani City', ownerId: 'u1', memberIds: ['u1'], status: 'active', createdAt: '2026-12-01', theme: { colour: '#0B4F3E' } } as unknown as EventDoc;
const contacts = [
  { id: 'c1', eventId: 'ev1', name: 'Mama <Asha>', phone: '+255712345678', group: 'family' },
  { id: 'c2', eventId: 'ev1', name: 'Baraka', phone: '', group: 'friends' },
] as unknown as ContactDoc[];
const pledges = [
  { id: 'p1', eventId: 'ev1', contactId: 'c1', amount: 200000 },
  { id: 'p2', eventId: 'ev1', contactId: 'c2', amount: 50000 },
] as unknown as PledgeDoc[];
const payments = [
  { id: 'pay1', eventId: 'ev1', pledgeId: 'p1', contactId: 'c1', amount: 150000, status: 'matched', method: 'mpesa', receivedAt: '2026-12-05', reference: 'QWE123' },
  { id: 'pay2', eventId: 'ev1', amount: 10000, status: 'unmatched', method: 'cash', receivedAt: '2026-12-06', payerName: 'Stranger' },
] as unknown as PaymentDoc[];
const snap: EventSnapshot = { event, lists: { contacts: contacts as never, pledges: pledges as never, payments: payments as never, budgetItems: [], meetings: [] } };
const labels = { sheet: (k: string) => ({ event: 'Event', contacts: 'Contributors', pledges: 'Pledges', payments: 'Payments' } as Record<string, string>)[k] ?? k, field: 'Field', value: 'Value', event: 'Event' };

describe('event export', () => {
  it('has the event sheet first and one sheet per list with rows (empty lists left out)', () => {
    const sheets = eventSheets(snap, labels);
    expect(sheets.map((s) => s.name)).toEqual(['Event', 'Contributors', 'Pledges', 'Payments']);
    expect(sheets[0].rows[0]).toEqual(['Field', 'Value']);
    expect(sheets[0].rows).toContainEqual(['theme', '{"colour":"#0B4F3E"}']);
    expect(sheets[1].rows[0]).toEqual(['id', 'name', 'phone', 'group']); // eventId dropped, id first
  });

  it('writes an Excel file that reads back', () => {
    const bytes = writeXlsx(eventSheets(snap, labels));
    expect(readXlsxSheets(bytes).map((s) => s.name)).toEqual(['Event', 'Contributors', 'Pledges', 'Payments']);
    const pay = readXlsxSheets(bytes)[3];
    expect(pay.rows[1]).toContain(150000);
    expect(parseXlsx(writeXlsx([eventSheets(snap, labels)[1]])).rows[0]).toMatchObject({ id: 'c1', name: 'Mama <Asha>' });
  });

  it('zips one CSV per list plus a README, with a BOM for Excel', () => {
    const files = unzipSync(csvZip(eventSheets(snap, labels), 'hello\nthere'));
    expect(Object.keys(files).sort()).toEqual(['README.txt', 'contributors.csv', 'event.csv', 'payments.csv', 'pledges.csv']);
    const csv = strFromU8(files['contributors.csv']);
    expect([...files['contributors.csv'].slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(csv).toContain('c1,Mama <Asha>,+255712345678,family');
    expect(strFromU8(files['README.txt'])).toBe('hello\r\nthere');
  });

  it('account exports keep the event columns up front', () => {
    expect(columnsOf([{ eventName: 'A', a: 1, id: 'x', eventId: 'e' }], true)).toEqual(['id', 'eventId', 'eventName', 'a']);
  });

  it('lists contributors with matched payments only', () => {
    expect(contributorLines(contacts, pledges, payments)).toEqual([
      { name: 'Baraka', phone: '', pledged: 50000, paid: 0, balance: 50000 },
      { name: 'Mama <Asha>', phone: '+255712345678', pledged: 200000, paid: 150000, balance: 50000 },
    ]);
  });

  it('prints a summary with totals, escaping names', () => {
    const l = new Proxy({}, { get: (_, k) => String(k) }) as PrintLabels;
    const html = printableHtml(snap, l, 'sw');
    expect(html).toContain('<html lang="sw">');
    expect(html).toContain('Harusi ya Neema &amp; Juma');
    expect(html).toContain('Mama &lt;Asha&gt;');
    expect(html).not.toContain('<Asha>');
    expect(html).toContain('TZS 250,000'); // pledged
    expect(html).toContain('TZS 160,000'); // collected incl. the unmatched payment
    expect(html).toContain('Stranger');
  });

  it('makes safe file names', () => {
    expect(fileSlug('Harusi ya Neema & Juma!')).toBe('harusi-ya-neema-juma');
    expect(fileSlug('Sherehe ya Zuhura — 2027')).toBe('sherehe-ya-zuhura-2027');
  });
});
