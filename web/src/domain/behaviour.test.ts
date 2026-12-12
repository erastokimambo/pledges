import { describe, expect, it } from 'vitest';
import { formatDate, monthGrid, parseTypedDate } from './dates';
import { haystack, matches } from './search';
import { cleanCode } from './codes';
import { groupDigits, parseMoney } from './money';

const today = new Date(2026, 9, 12); // 12 Oct 2026
const p = (s: string) => parseTypedDate(s, today);

describe('typed dates', () => {
  it('reads shortcuts', () => {
    expect(p('t')).toEqual({ ok: true, iso: '2026-10-12' });
    expect(p('y')).toEqual({ ok: true, iso: '2026-10-11' });
    expect(p('-3')).toEqual({ ok: true, iso: '2026-10-09' });
    expect(p('+7')).toEqual({ ok: true, iso: '2026-10-19' });
    expect(p('15')).toEqual({ ok: true, iso: '2026-10-15' });
    expect(p('leo')).toEqual({ ok: true, iso: '2026-10-12' });
  });
  it('reads day-first and named months', () => {
    expect(p('12/10/2026')).toEqual({ ok: true, iso: '2026-10-12' });
    expect(p('3-2-27')).toEqual({ ok: true, iso: '2027-02-03' });
    expect(p('12 Oct')).toEqual({ ok: true, iso: '2026-10-12' });
    expect(p('Oct 12 2026')).toEqual({ ok: true, iso: '2026-10-12' });
    expect(p('5 desemba 2026')).toEqual({ ok: true, iso: '2026-12-05' });
    expect(p('2026-10-12')).toEqual({ ok: true, iso: '2026-10-12' });
  });
  it('refuses impossible dates instead of rolling over', () => {
    expect(p('31/02/2026')).toEqual({ ok: false, reason: 'invalid' });
    expect(p('12/13/2026')).toEqual({ ok: false, reason: 'invalid' });
    expect(p('banana')).toEqual({ ok: false, reason: 'invalid' });
    expect(p('')).toEqual({ ok: false, reason: 'empty' });
  });
  it('shows dates as 12 Oct 2026', () => {
    expect(formatDate('2026-10-12')).toBe('12 Oct 2026');
    expect(formatDate('')).toBe('');
  });
  it('starts weeks on Monday', () => {
    const g = monthGrid(2026, 9); // Oct 2026 starts on a Thursday
    expect(g[0].slice(0, 3)).toEqual([null, null, null]);
    expect(g[0][3]?.getDate()).toBe(1);
  });
});

describe('search', () => {
  const row = haystack(['Juma Hardware', '+255714876756']);
  it('matches every word in any order', () => {
    expect(matches('juma hard', row)).toBe(true);
    expect(matches('hard juma', row)).toBe(true);
    expect(matches('juma soft', row)).toBe(false);
  });
  it('matches phones by the last 9 digits', () => {
    expect(matches('0714 876 756', row)).toBe(true);
    expect(matches('714876756', row)).toBe(true);
    expect(matches('+255 714-876-756', row)).toBe(true);
    expect(matches('0715 876 756', row)).toBe(false);
  });
});

describe('codes and money', () => {
  it('cleans pasted codes', () => {
    expect(cleanCode('089 219')).toBe('089219');
    expect(cleanCode('0 8 9 2 1 9')).toBe('089219');
    expect(cleanCode('089-219')).toBe('089219');
    expect(cleanCode('089219 is your sign-in code')).toBe('089219');
    expect(cleanCode('Your Pledges code: 553201. Valid 10 min')).toBe('553201');
  });
  it('reads pasted amounts', () => {
    expect(parseMoney('TZS 1,500')).toBe(1500);
    expect(parseMoney('Tsh 250,000/=')).toBe(250000);
    expect(parseMoney('')).toBeNull();
    expect(groupDigits(1500000)).toBe('1,500,000');
  });
});

import { normalizePhone as np, formatPhone as fp } from './phone';
describe('phone numbers with country codes', () => {
  it('Tanzania is the default and takes 0, 255, +255 and 00255', () => {
    for (const x of ['0754 123 456', '754123456', '255754123456', '+255 754 123 456', '00255754123456', '+255 0754 123 456'])
      expect(np(x)).toBe('+255754123456');
    expect(np('0154 123 456')).toBeNull();
  });
  it('other countries by + or 00, or by picking the country', () => {
    expect(np('+254 712 345 678')).toBe('+254712345678');
    expect(np('00256 772 123 456')).toBe('+256772123456');
    expect(np('0712 345 678', 'KE')).toBe('+254712345678');
    expect(np('+254 0712 345 678')).toBe('+254712345678');
    expect(np('+44 7700 900123')).toBe('+447700900123');
    expect(np('+254 712')).toBeNull();
  });
  it('shows Tanzanian numbers locally and others with their code', () => {
    expect(fp('+255754123456')).toBe('0754 123 456');
    expect(fp('+254712345678')).toBe('+254 712 345 678');
  });
});

import { cardCodeOk, checkChar, cleanCardCode, formatCardCode, makeCardCode } from './cardCode';
describe('card codes with a check character', () => {
  it('new codes pass, and any single typo or swap of neighbours fails', () => {
    let seed = 7;
    const rnd = (k: number) => Uint8Array.from({ length: k }, () => (seed = (seed * 1103515245 + 12345) % 2147483648) % 256);
    for (let n = 0; n < 200; n++) {
      const c = makeCardCode(rnd);
      expect(cardCodeOk(c)).toBe(true);
      const i = n % 8;
      const typo = c.slice(0, i) + (c[i] === 'A' ? 'B' : 'A') + c.slice(i + 1);
      expect(cardCodeOk(typo)).toBe(false);
      const j = n % 7;
      if (c[j] !== c[j + 1]) expect(cardCodeOk(c.slice(0, j) + c[j + 1] + c[j] + c.slice(j + 2))).toBe(false);
    }
  });
  it('cleans and formats', () => {
    expect(cleanCardCode('k7qm 4r-tx')).toBe('K7QM4RTX');
    expect(cleanCardCode('O0I1AB')).toBe('AB');
    expect(formatCardCode('K7QM4RTX')).toBe('K7QM 4RTX');
    expect(checkChar('AAAAAAA')).toHaveLength(1);
  });
});
