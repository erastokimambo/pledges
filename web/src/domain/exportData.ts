// Full data export (PDPA "right to a copy"): an event or an account as one Excel workbook (a sheet per list),
// a zip of CSV files, or a printable summary to save as PDF. Pure functions; the app loads the rows
// (data/exportData.ts) and the person downloads the files.

import Papa from 'papaparse';
import { strToU8, zipSync } from 'fflate';
import type { BudgetItemDoc, CollectionName, ContactDoc, EventDoc, PaymentDoc, PledgeDoc } from './types';
import { eventTotals, paidByPledge, tzs } from './money';
import { formatDate } from './dates';
import { objectsToRows, writeXlsx, type Cell, type Sheet } from './xlsx';

/** The lists in an event export, in the order people look for them. */
export const EVENT_LISTS = [
  'contacts', 'pledges', 'payments', 'budgetItems', 'moneyIn', 'vendorPayments', 'cards', 'members',
  'meetings', 'messages', 'orders', 'thankYouPlans', 'autoMessages', 'wishes', 'audit',
] as const satisfies readonly CollectionName[];
export type EventList = (typeof EVENT_LISTS)[number];

export type Row = Record<string, unknown>;
export interface EventSnapshot { event: EventDoc; lists: Partial<Record<EventList, Row[]>> }

/** Columns: id first, then the rest as they appear; eventId dropped unless asked for (account exports mix events). */
export function columnsOf(rows: Row[], keepEventId = false): string[] {
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) seen.add(k);
  if (!keepEventId) seen.delete('eventId');
  const cols = [...seen];
  const front = ['id', ...(keepEventId ? ['eventId', 'eventName'] : [])].filter((c) => seen.has(c));
  return [...front, ...cols.filter((c) => !front.includes(c))];
}

/** Key / value rows for one record (nested values as JSON). */
export function recordRows(doc: Row, head: [string, string]): Cell[][] {
  return [head, ...Object.entries(doc).map(([k, v]) => [k, v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : (v as Cell)] as Cell[])];
}

export interface Labels { sheet: (list: string) => string; field: string; value: string; event: string }

/** One sheet for the event's own details, then one per list that has rows (empty lists are left out). */
export function eventSheets(snap: EventSnapshot, l: Labels): Sheet[] {
  const sheets: Sheet[] = [{ name: l.sheet('event'), rows: recordRows(snap.event as unknown as Row, [l.field, l.value]) }];
  for (const list of EVENT_LISTS) {
    const rows = snap.lists[list] ?? [];
    if (rows.length) sheets.push({ name: l.sheet(list), rows: objectsToRows(rows, columnsOf(rows)) });
  }
  return sheets;
}

const csvCell = (c: Cell) => (c === null || c === undefined ? '' : c);

/** A zip with one CSV per sheet (UTF-8 with BOM so Excel shows Swahili names right) and a README. */
export function csvZip(sheets: Sheet[], readme: string): Uint8Array {
  const files: Record<string, Uint8Array> = { 'README.txt': strToU8(readme.replace(/\n/g, '\r\n')) };
  const used = new Set<string>();
  for (const s of sheets) {
    let name = fileSlug(s.name) || 'sheet';
    for (let n = 2; used.has(name); n += 1) name = `${fileSlug(s.name)}-${n}`;
    used.add(name);
    files[`${name}.csv`] = strToU8('﻿' + Papa.unparse(s.rows.map((r) => r.map(csvCell))));
  }
  return zipSync(files, { level: 6 });
}

export const xlsxFile = (sheets: Sheet[]) => writeXlsx(sheets);

/** "Harusi ya Neema & Juma!" -> "harusi-ya-neema-juma". */
export function fileSlug(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- printable summary (save as PDF)

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface PrintLabels {
  title: string; generated: string; date: string; venue: string;
  pledged: string; collected: string; outstanding: string; budget: string; spent: string;
  contributors: string; name: string; phone: string; pledge: string; paid: string; balance: string;
  payments: string; when: string; amount: string; method: string; reference: string; payer: string;
  budgetItems: string; item: string; vendor: string; agreed: string;
  total: string; none: string;
}

/** Contributors with what they pledged and paid (matched payments, through their pledges). */
export function contributorLines(contacts: ContactDoc[], pledges: PledgeDoc[], payments: PaymentDoc[]) {
  const byPledge = paidByPledge(payments);
  return contacts.map((c) => {
    const mine = pledges.filter((p) => p.contactId === c.id);
    const pledged = mine.reduce((s, p) => s + p.amount, 0);
    const paid = mine.reduce((s, p) => s + (byPledge.get(p.id) ?? 0), 0);
    return { name: c.name, phone: c.phone, pledged, paid, balance: Math.max(0, pledged - paid) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** A self-contained, printable HTML page summarising the event. Opened in a new tab; the browser saves it as PDF. */
export function printableHtml(snap: EventSnapshot, l: PrintLabels, lang: string): string {
  const contacts = (snap.lists.contacts ?? []) as unknown as ContactDoc[];
  const pledges = (snap.lists.pledges ?? []) as unknown as PledgeDoc[];
  const payments = (snap.lists.payments ?? []) as unknown as PaymentDoc[];
  const budget = (snap.lists.budgetItems ?? []) as unknown as BudgetItemDoc[];
  const moneyIn = (snap.lists.moneyIn ?? []) as unknown as { amount: number }[];
  const t = eventTotals(pledges, payments, budget, moneyIn);
  const lines = contributorLines(contacts, pledges, payments);
  const name = (id?: string) => contacts.find((c) => c.id === id)?.name ?? '';
  const num = (n: number) => `<td class="n">${esc(tzs(n))}</td>`;
  // The last `nums` columns hold amounts (right-aligned).
  const table = (head: string[], nums: number, rows: string[], foot?: string) => rows.length
    ? `<table><thead><tr>${head.map((h, i) => `<th${i >= head.length - nums ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>${foot ?? ''}</table>`
    : `<p class="muted">${esc(l.none)}</p>`;

  const sum = (k: 'pledged' | 'paid' | 'balance') => lines.reduce((s, x) => s + x[k], 0);
  return `<!DOCTYPE html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(snap.event.name)} · ${esc(l.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font: 11px/1.45 Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #132620; margin: 0; }
  h1 { font-size: 22px; margin: 0 0 2px; color: #0B4F3E; } h2 { font-size: 14px; margin: 22px 0 6px; color: #0B4F3E; }
  .muted { color: #4A5D56; } .meta { margin-bottom: 14px; }
  .cards { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
  .card { border: 1px solid #E2E8E4; border-radius: 8px; padding: 8px 10px; } .card b { display: block; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #E2E8E4; vertical-align: top; }
  th { background: #EAF1EC; font-weight: 600; } td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 2px solid #132620; } tr { break-inside: avoid; }
</style></head><body>
<h1>${esc(snap.event.name)}</h1>
<div class="meta muted">${esc(l.title)} · ${esc(l.date)}: ${esc(formatDate(snap.event.date) || '—')} · ${esc(l.venue)}: ${esc(snap.event.venue || '—')} · ${esc(l.generated)} ${esc(formatDate(today()))}</div>
<div class="cards">
  <div class="card">${esc(l.pledged)}<b>${esc(tzs(t.pledged))}</b></div>
  <div class="card">${esc(l.collected)}<b>${esc(tzs(t.collected))}</b></div>
  <div class="card">${esc(l.outstanding)}<b>${esc(tzs(t.outstanding))}</b></div>
  <div class="card">${esc(l.budget)}<b>${esc(tzs(t.budget))}</b></div>
  <div class="card">${esc(l.spent)}<b>${esc(tzs(t.spent))}</b></div>
</div>
<h2>${esc(l.contributors)} (${lines.length})</h2>
${table([l.name, l.phone, l.pledge, l.paid, l.balance], 3,
    lines.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.phone || '—')}</td>${num(x.pledged)}${num(x.paid)}${num(x.balance)}</tr>`),
    `<tfoot><tr><td colspan="2">${esc(l.total)}</td>${num(sum('pledged'))}${num(sum('paid'))}${num(sum('balance'))}</tr></tfoot>`)}
<h2>${esc(l.payments)} (${payments.length})</h2>
${table([l.when, l.payer, l.method, l.reference, l.amount], 1,
    payments.slice().sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt)))
      .map((p) => `<tr><td>${esc(formatDate(String(p.receivedAt).slice(0, 10)) || '—')}</td><td>${esc(name(p.contactId) || p.payerName || '—')}</td><td>${esc(p.method)}</td><td>${esc(p.reference || '—')}</td>${num(p.amount)}</tr>`),
    `<tfoot><tr><td colspan="4">${esc(l.total)}</td>${num(t.collected)}</tr></tfoot>`)}
<h2>${esc(l.budgetItems)} (${budget.length})</h2>
${table([l.item, l.vendor, l.agreed, l.paid, l.balance], 3,
    budget.map((b) => `<tr><td>${esc(b.description || b.category)}</td><td>${esc(b.vendor || '—')}</td>${num(b.agreedAmount)}${num(b.paidAmount)}${num(Math.max(0, b.agreedAmount - b.paidAmount))}</tr>`),
    `<tfoot><tr><td colspan="2">${esc(l.total)}</td>${num(t.budget)}${num(t.spent)}${num(Math.max(0, t.budget - t.spent))}</tr></tfoot>`)}
<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });</script>
</body></html>`;
}
