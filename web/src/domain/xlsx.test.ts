import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colIndex, colName, parseXlsx, readXlsxSheets, serialToDate, writeXlsx, objectsToRows } from './xlsx';

const fixture = new Uint8Array(readFileSync(new URL('./__fixtures__/contacts.xlsx', import.meta.url)));

describe('xlsx', () => {
  it('reads a real Excel file (made by openpyxl): shared strings, numbers, dates, gaps', () => {
    const f = parseXlsx(fixture);
    expect(f.headers).toEqual(['Jina', 'Simu', 'Ahadi', 'Tarehe']);
    expect(f.rows).toEqual([
      { Jina: 'Asha & Juma', Simu: '0712 345 678', Ahadi: '150000', Tarehe: '2026-12-20' },
      { Jina: 'Baraka', Simu: '+255754000111', Ahadi: '', Tarehe: '' },
      { Jina: 'Neema', Simu: '255688123456', Ahadi: '50000', Tarehe: '2027-01-05' },
    ]);
  });

  it('lists every sheet by name', () => {
    expect(readXlsxSheets(fixture).map((s) => s.name)).toEqual(['Wachangiaji', 'Other']);
  });

  it('round-trips what it writes, including symbols and Swahili text', () => {
    const bytes = writeXlsx([
      { name: 'Ahadi', rows: objectsToRows([{ Name: 'Mama <Ali> & "Co"', Amount: 1500000 }, { Name: 'Zuhura', Amount: 2.5 }]) },
      { name: 'Ahadi', rows: [['dup name']] },
      { name: 'Bad/name:*?', rows: [] },
    ]);
    const sheets = readXlsxSheets(bytes);
    expect(sheets.map((s) => s.name)).toEqual(['Ahadi', 'Ahadi 2', 'Bad name']);
    expect(parseXlsx(bytes).rows).toEqual([{ Name: 'Mama <Ali> & "Co"', Amount: '1500000' }, { Name: 'Zuhura', Amount: '2.5' }]);
  });

  it('refuses files that are not xlsx', () => {
    expect(() => parseXlsx(new TextEncoder().encode('Name,Phone\nA,1'))).toThrow(/Excel/);
  });

  it('converts columns and serial dates', () => {
    expect(colIndex('A1')).toBe(0);
    expect(colIndex('AB7')).toBe(27);
    expect(colName(27)).toBe('AB');
    expect(colName(0)).toBe('A');
    expect(serialToDate(46376)).toBe('2026-12-20');
  });
});
