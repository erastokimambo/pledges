// Dates the Pledges way: shown as "12 Oct 2026", stored and posted as YYYY-MM-DD, weeks start on Monday.
// parseTypedDate turns what people type into a real date, and refuses impossible ones.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// Swahili month names (Januari … Desemba) so typing in either language works.
const MONTHS_SW = ['januari', 'februari', 'machi', 'aprili', 'mei', 'juni', 'julai', 'agosti', 'septemba', 'oktoba', 'novemba', 'desemba'];

const pad = (n: number) => String(n).padStart(2, '0');

export const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function fromIso(iso: string | undefined | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m) return null;
  return make(+m[1], +m[2], +m[3]);
}

/** A real local date, or null when the day doesn't exist (31 Feb, month 13). */
function make(y: number, m: number, d: number): Date | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const x = new Date(y, m - 1, d);
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d ? x : null;
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** "12 Oct 2026" — the one way dates are shown everywhere. Empty in, empty out. */
export function formatDate(iso?: string | null): string {
  const d = fromIso(iso);
  if (!d) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()][0].toUpperCase()}${MONTHS[d.getMonth()].slice(1)} ${d.getFullYear()}`;
}

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return -1;
  let i = MONTHS.findIndex((m) => w.startsWith(m));
  if (i < 0) i = MONTHS_SW.findIndex((m) => m.startsWith(w) || w.startsWith(m));
  return i;
}

export type Parsed = { ok: true; iso: string } | { ok: false; reason: 'empty' | 'invalid' };

/**
 * Typed dates: "12/10/2026" (day first), "12-10-26", "2026-10-12", "12 Oct", "Oct 12 2026",
 * "t" today, "y" yesterday, "-3" / "+7" days from today, "15" the 15th of this month.
 */
export function parseTypedDate(raw: string, today = new Date()): Parsed {
  const s = raw.trim().toLowerCase();
  if (!s) return { ok: false, reason: 'empty' };
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const ok = (d: Date | null): Parsed => (d ? { ok: true, iso: toIso(d) } : { ok: false, reason: 'invalid' });

  if (s === 't' || s === 'today' || s === 'leo') return ok(base);
  if (s === 'y' || s === 'yesterday' || s === 'jana') return ok(addDays(base, -1));
  if (s === 'kesho' || s === 'tomorrow') return ok(addDays(base, 1));
  let m = /^([+-])\s*(\d{1,4})$/.exec(s);
  if (m) return ok(addDays(base, (m[1] === '-' ? -1 : 1) * +m[2]));
  m = /^(\d{1,2})$/.exec(s);
  if (m) return ok(make(base.getFullYear(), base.getMonth() + 1, +m[1]));
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return ok(make(+m[1], +m[2], +m[3]));
  m = /^(\d{1,2})[-/.\s](\d{1,2})(?:[-/.\s](\d{2}|\d{4}))?$/.exec(s);
  if (m) return ok(make(year(m[3], base), +m[2], +m[1]));
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]+\.?)(?:,?[\s-]+(\d{2}|\d{4}))?$/.exec(s);
  if (m && monthIndex(m[2]) >= 0) return ok(make(year(m[3], base), monthIndex(m[2]) + 1, +m[1]));
  m = /^([a-z]+\.?)[\s-]+(\d{1,2})(?:st|nd|rd|th)?(?:,?[\s-]+(\d{2}|\d{4}))?$/.exec(s);
  if (m && monthIndex(m[1]) >= 0) return ok(make(year(m[3], base), monthIndex(m[1]) + 1, +m[2]));
  return { ok: false, reason: 'invalid' };
}

function year(y: string | undefined, base: Date): number {
  if (!y) return base.getFullYear();
  return y.length === 2 ? 2000 + +y : +y;
}

/** The weeks of a month for a calendar grid, Monday first; days outside the month are null. */
export function monthGrid(year: number, month: number): (Date | null)[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => new Date(year, month, i + 1))];
  while (cells.length % 7) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export { addDays };
