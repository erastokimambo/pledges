import { describe, it, expect } from 'vitest';
import { arrivals, insideCount, newOpId, parseCardCode, verdict, type GuestEntry, type PendingScan } from './checkin';

const g = (code: string, headcount: number, checkedIn = 0): GuestEntry => ({ cardId: code, code, guestName: code, headcount, checkedIn });

describe('parseCardCode', () => {
  it('reads links, bare codes and typed codes', () => {
    expect(parseCardCode('https://pledges-8xs.pages.dev/c/ABCD2345')).toBe('ABCD2345');
    expect(parseCardCode('https://michango.co.tz/c/ABCD2345/?utm=x')).toBe('ABCD2345');
    expect(parseCardCode('ABCD2345')).toBe('ABCD2345');
    expect(parseCardCode(' abcd 2345 ')).toBe('ABCD2345');
    expect(parseCardCode('abcd-2345')).toBe('ABCD2345');
  });
  it('rejects things that are not card codes', () => {
    expect(parseCardCode('')).toBeNull();
    expect(parseCardCode('https://example.com/menu')).toBeNull();
    expect(parseCardCode('WIFI:S:Ukumbi;T:WPA;P:secret;;')).toBeNull();
    expect(parseCardCode('AB')).toBeNull();
  });
});

describe('check-in verdicts', () => {
  const guests = new Map([['AAAA2222', g('AAAA2222', 2)], ['BBBB3333', g('BBBB3333', 1, 1)]]);

  it('lets in up to the card headcount, counting unsynced scans', () => {
    expect(verdict('AAAA2222', guests, [])).toMatchObject({ kind: 'ok', inside: 0, left: 2 });
    const pending: PendingScan[] = [{ id: '1', code: 'AAAA2222', people: 1, at: '' }];
    expect(verdict('AAAA2222', guests, pending)).toMatchObject({ kind: 'ok', inside: 1, left: 1 });
    pending.push({ id: '2', code: 'AAAA2222', people: 1, at: '' });
    expect(verdict('AAAA2222', guests, pending)).toMatchObject({ kind: 'full', inside: 2 });
  });

  it('flags a card that is already used and an unknown card', () => {
    expect(verdict('BBBB3333', guests, []).kind).toBe('full');
    expect(verdict('ZZZZ9999', guests, []).kind).toBe('unknown');
  });

  it('adds up arrivals', () => {
    const pending: PendingScan[] = [{ id: '1', code: 'AAAA2222', people: 2, at: '' }];
    expect(arrivals([...guests.values()], pending)).toEqual({ inside: 3, expected: 3, cardsUsed: 2, cards: 2 });
    expect(insideCount(guests.get('AAAA2222')!, pending)).toBe(2);
  });

  it('makes distinct op ids', () => {
    expect(newOpId()).not.toBe(newOpId());
    expect(newOpId(0)).toMatch(/^ci_0_[0-9a-f]{12}$/);
  });
});
