// Shared import/export engine: parse a file, suggest column mapping, preview with
// errors and duplicates flagged, then commit as one batch that can be undone.

import Papa from 'papaparse';
import { normalizePhone } from './phone';

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
  kind?: 'text' | 'phone' | 'number' | 'date';
}

export interface ParsedFile {
  headers: string[];
  rows: Record<string, string>[];
}

export function parseCsvText(text: string): ParsedFile {
  const res = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: true });
  return { headers: res.meta.fields ?? [], rows: res.data };
}

/** Minimal vCard (.vcf) reader: FN + first TEL per card. */
export function parseVcf(text: string): ParsedFile {
  const rows: Record<string, string>[] = [];
  for (const block of text.split(/BEGIN:VCARD/i).slice(1)) {
    const fn = block.match(/^FN[^:]*:(.+)$/im)?.[1]?.trim() ?? '';
    const tel = block.match(/^TEL[^:]*:(.+)$/im)?.[1]?.trim() ?? '';
    if (fn || tel) rows.push({ Name: fn, Phone: tel });
  }
  return { headers: ['Name', 'Phone'], rows };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function suggestMapping(headers: string[], fields: FieldDef[]): Record<string, string | ''> {
  const out: Record<string, string | ''> = {};
  for (const f of fields) {
    const cands = [f.key, f.label, ...f.aliases].map(norm);
    out[f.key] = headers.find((h) => cands.includes(norm(h))) ?? headers.find((h) => cands.some((c) => norm(h).includes(c))) ?? '';
  }
  return out;
}

export interface PreviewRow {
  index: number;
  values: Record<string, string | number>;
  errors: string[];
  duplicate: boolean;
}

export function buildPreview(
  file: ParsedFile,
  mapping: Record<string, string>,
  fields: FieldDef[],
  existingPhones: Set<string> = new Set(),
): PreviewRow[] {
  const seen = new Set<string>();
  return file.rows.map((r, index) => {
    const values: Record<string, string | number> = {};
    const errors: string[] = [];
    for (const f of fields) {
      const raw = (mapping[f.key] ? r[mapping[f.key]] : '')?.toString().trim() ?? '';
      if (!raw) {
        if (f.required) errors.push(`${f.label} missing`);
        continue;
      }
      if (f.kind === 'phone') {
        const p = normalizePhone(raw);
        if (!p) errors.push(`Invalid phone "${raw}"`);
        else values[f.key] = p;
      } else if (f.kind === 'number') {
        const n = Number(raw.replace(/[^\d.-]/g, ''));
        if (!Number.isFinite(n)) errors.push(`Invalid number "${raw}"`);
        else values[f.key] = Math.round(n);
      } else values[f.key] = raw;
    }
    const phone = values.phone as string | undefined;
    const duplicate = !!phone && (existingPhones.has(phone) || seen.has(phone));
    if (phone) seen.add(phone);
    return { index, values, errors, duplicate };
  });
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  return Papa.unparse(rows, columns ? { columns } : undefined);
}

export function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿' + text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const CONTACT_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Name', required: true, aliases: ['jina', 'full name', 'fn', 'contact'] },
  { key: 'phone', label: 'Phone', required: true, kind: 'phone', aliases: ['simu', 'mobile', 'number', 'tel', 'namba'] },
  { key: 'group', label: 'Group', aliases: ['kundi', 'category', 'side'] },
  { key: 'amount', label: 'Pledge amount', kind: 'number', aliases: ['ahadi', 'pledge', 'kiasi', 'amount'] },
];

export const BUDGET_FIELDS: FieldDef[] = [
  { key: 'category', label: 'Category', required: true, aliases: ['item', 'kipengele'] },
  { key: 'description', label: 'Description', aliases: ['maelezo', 'details'] },
  { key: 'vendor', label: 'Vendor', aliases: ['supplier', 'mtoa huduma'] },
  { key: 'vendorContact', label: 'Contact person', aliases: ['contact', 'mhusika'] },
  { key: 'vendorPhone', label: 'Vendor phone', aliases: ['phone', 'simu', 'namba'] },
  { key: 'vendorLocation', label: 'Location', aliases: ['area', 'mahali', 'eneo'] },
  { key: 'agreedAmount', label: 'Agreed amount', required: true, kind: 'number', aliases: ['amount', 'cost', 'gharama'] },
  { key: 'paidAmount', label: 'Paid', kind: 'number', aliases: ['deposit', 'advance', 'paid'] },
  { key: 'hostPaid', label: 'Paid by hosts', kind: 'number', aliases: ['by hosts', 'host paid', 'family paid', 'wenye shughuli'] },
];
