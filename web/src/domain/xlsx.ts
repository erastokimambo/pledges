// Small, dependency-light Excel (.xlsx) reader and writer.
// An .xlsx file is a zip of XML parts; fflate unzips/zips it and the XML is regular enough to read
// with a few patterns. Reading covers what people actually upload: the first sheet that has data,
// shared and inline strings, numbers, booleans, and date cells (turned into YYYY-MM-DD).
// The old binary .xls format is not supported; the importer asks for .xlsx or CSV instead.

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ParsedFile } from './csv';

export type Cell = string | number | null | undefined;
export interface Sheet { name: string; rows: Cell[][] }

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

const encode = (s: string) => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // XML 1.0 forbids most control characters; drop them instead of writing a broken file.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** Text of every <t> inside a fragment (handles rich text runs). */
const textOf = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => decode(m[1] ?? '')).join('');

/** "B12" -> 1 (zero-based column). */
export function colIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Excel serial day (1900 system) -> YYYY-MM-DD. */
export function serialToDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400000);
  return new Date(ms).toISOString().slice(0, 10);
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

/** Style index -> is this a date format? */
function dateStyles(stylesXml: string | undefined): boolean[] {
  if (!stylesXml) return [];
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\s[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId'));
    custom.set(id, decode(attr(m[0], 'formatCode') ?? ''));
  }
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? '';
  return [...xfs.matchAll(/<xf\s[^>]*?\/?>/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    if (BUILTIN_DATE_FORMATS.has(id)) return true;
    const code = custom.get(id);
    if (!code) return false;
    // Strip quoted text and [colour]/[$-xx] blocks, then look for day/month/year tokens.
    const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
    return /[dy]/i.test(bare) || /m{3,}/i.test(bare);
  });
}

function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return parts.join('/');
}

/** Every sheet in the workbook, in tab order, as rows of cells. */
export function readXlsxSheets(bytes: Uint8Array): Sheet[] {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { throw new Error('Not an Excel (.xlsx) file'); }
  const text = (p: string) => (files[p] ? strFromU8(files[p]) : undefined);
  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new Error('Not an Excel (.xlsx) file');

  const rels = new Map<string, string>();
  for (const m of (text('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s[^>]*>/g)) {
    const id = attr(m[0], 'Id'); const target = attr(m[0], 'Target');
    if (id && target) rels.set(id, resolve('xl/workbook.xml', target));
  }
  const shared = [...(text('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ''));
  const isDate = dateStyles(text('xl/styles.xml'));

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\s[^>]*>/g)) {
    const name = decode(attr(m[0], 'name') ?? `Sheet${sheets.length + 1}`);
    const rid = attr(m[0], 'r:id') ?? /\s\w+:id="([^"]*)"/.exec(m[0])?.[1];
    const xml = rid && rels.has(rid) ? text(rels.get(rid)!) : undefined;
    if (!xml) continue;
    const rows: Cell[][] = [];
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rowNum = Number(attr(rm[0], 'r') ?? rows.length + 1) - 1;
      const row: Cell[] = [];
      let next = 0;
      for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const open = `<c${cm[1]}>`;
        const ref = attr(open, 'r');
        const col = ref ? colIndex(ref) : next;
        next = col + 1;
        const type = attr(open, 't') ?? 'n';
        const body = cm[2] ?? '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value: Cell = null;
        if (type === 's') value = v !== undefined ? shared[Number(v)] ?? '' : '';
        else if (type === 'inlineStr') value = textOf(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
        else if (type === 'str' || type === 'e') value = v !== undefined ? decode(v) : '';
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== undefined && v !== '') {
          const n = Number(v);
          const s = Number(attr(open, 's') ?? 0);
          value = isDate[s] && Number.isFinite(n) ? serialToDate(n) : n;
        }
        row[col] = value;
      }
      rows[rowNum] = row;
    }
    sheets.push({ name, rows: Array.from(rows, (r) => r ?? []) });
  }
  return sheets;
}

const cellText = (c: Cell) => (c === null || c === undefined ? '' : typeof c === 'number' ? String(c) : c.trim());

/** First sheet with data, as headers + rows (the same shape the CSV reader gives). */
export function parseXlsx(bytes: Uint8Array): ParsedFile {
  const sheets = readXlsxSheets(bytes);
  for (const sheet of sheets) {
    const rows = sheet.rows.filter((r) => r.some((c) => cellText(c) !== ''));
    if (!rows.length) continue;
    const [head, ...body] = rows;
    const width = Math.max(...rows.map((r) => r.length));
    const seen = new Map<string, number>();
    const headers = Array.from({ length: width }, (_, i) => {
      let h = cellText(head[i]) || `Column ${colName(i)}`;
      const n = (seen.get(h) ?? 0) + 1;
      seen.set(h, n);
      if (n > 1) h = `${h} (${n})`;
      return h;
    });
    const used = headers.map((_, i) => rows.some((r) => cellText(r[i]) !== ''));
    const keep = headers.filter((_, i) => used[i]);
    return {
      headers: keep,
      rows: body.map((r) => Object.fromEntries(headers.flatMap((h, i) => (used[i] ? [[h, cellText(r[i])]] : [])))),
    };
  }
  return { headers: [], rows: [] };
}

// ---------------------------------------------------------------- writing

const safeSheetName = (name: string, used: Set<string>) => {
  const base = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let n = 1;
  let out = base;
  while (used.has(out.toLowerCase())) { n += 1; out = `${base.slice(0, 28)} ${n}`; }
  used.add(out.toLowerCase());
  return out;
};

/** Build an .xlsx file. The first row of each sheet is written bold (as headers). */
export function writeXlsx(sheets: Sheet[]): Uint8Array {
  const used = new Set<string>();
  const list = (sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }]).map((s) => ({ ...s, name: safeSheetName(s.name, used) }));
  const files: Record<string, Uint8Array> = {};
  const put = (p: string, xml: string) => { files[p] = strToU8(xml); };
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  put('[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '</Types>');
  put('_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '</Relationships>');
  put('xl/workbook.xml', `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>`
    + list.map((s, i) => `<sheet name="${encode(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
    + '</sheets></workbook>');
  put('xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + '</Relationships>');
  // Style 0 = normal, 1 = bold header, 2 = whole numbers with thousands commas.
  put('xl/styles.xml', `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>');

  list.forEach((s, i) => {
    const rows = s.rows.map((r, ri) => {
      const cells = r.map((c, ci) => {
        if (c === null || c === undefined || c === '') return '';
        const ref = `${colName(ci)}${ri + 1}`;
        if (typeof c === 'number' && Number.isFinite(c)) return `<c r="${ref}"${ri === 0 ? ' s="1"' : Number.isInteger(c) ? ' s="2"' : ''}><v>${c}</v></c>`;
        return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${encode(String(c))}</t></is></c>`;
      }).join('');
      return `<row r="${ri + 1}">${cells}</row>`;
    }).join('');
    const freeze = s.rows.length > 1
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : '';
    put(`xl/worksheets/sheet${i + 1}.xml`, `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}<sheetData>${rows}</sheetData></worksheet>`);
  });
  return zipSync(files, { level: 6 });
}

/** Rows of objects -> sheet rows with a header row (columns in the given order). */
export function objectsToRows(objs: Record<string, unknown>[], columns?: string[]): Cell[][] {
  const cols = columns ?? [...new Set(objs.flatMap((o) => Object.keys(o)))];
  const cell = (v: unknown): Cell => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  };
  return [cols, ...objs.map((o) => cols.map((c) => cell(o[c])))];
}

export function downloadBytes(filename: string, bytes: Uint8Array, mime: string) {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
