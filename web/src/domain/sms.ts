// Parses mobile money confirmation messages pasted or forwarded by the treasurer
// (and sent by the Android companion app). Message formats change, so the parser
// looks for the parts it needs rather than matching one exact template.

import type { PaymentMethod } from './types';
import { normalizePhone } from './phone';

export interface ParsedPayment {
  amount: number;
  method: PaymentMethod;
  reference?: string;
  payerName?: string;
  payerPhone?: string;
  receivedAt?: string;
  raw: string;
}

const PROVIDERS: [RegExp, PaymentMethod][] = [
  [/m-?pesa/i, 'mpesa'],
  [/mixx|tigo\s*pesa|yas/i, 'mixx'],
  [/airtel/i, 'airtel'],
  [/halo\s*pesa|halotel/i, 'halopesa'],
  [/\bbank\b|crdb|nmb|nbc|stanbic|equity/i, 'bank'],
];

function detectMethod(t: string): PaymentMethod {
  for (const [re, m] of PROVIDERS) if (re.test(t)) return m;
  return 'other';
}

function parseAmount(t: string): number | null {
  // "Tsh50,000.00", "TZS 50000", "50,000 TSh"
  const m =
    t.match(/(?:tsh|tzs|sh)\.?\s*([\d,]+(?:\.\d{1,2})?)/i) ??
    t.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:tsh|tzs)\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function parseReference(t: string): string | undefined {
  const m =
    t.match(/(?:muamala|kumbukumbu|trans(?:action)?\s*id|txn\s*id|ref(?:erence)?(?:\s*no)?)[\s.:#-]*([A-Z0-9]{6,20})/i) ??
    t.match(/^\s*([A-Z0-9]{8,12})\s+(?:confirmed|imethibitishwa)/im) ??
    t.match(/\b([A-Z]{2,4}\d[A-Z0-9]{5,14})\b/);
  return m?.[1]?.toUpperCase();
}

function parsePayer(t: string): { name?: string; phone?: string } {
  const phoneMatch = t.match(/(?:\+?255|0)[67]\d{8}/);
  const phone = phoneMatch ? normalizePhone(phoneMatch[0]) ?? undefined : undefined;
  // "from JOHN DOE 0712..." / "kutoka kwa JOHN DOE" / "received ... from JOHN DOE"
  const nameMatch =
    t.match(/(?:from|kutoka(?:\s+kwa)?)\s+(?:\+?\d[\d\s]{8,}\s*[-,]?\s*)?([A-Za-z][A-Za-z'. ]{1,60}?)(?=\s*(?:\+?255|0[67]\d|\(|,|\.|\s+on\s|\s+tarehe|\s+mnamo|$))/i);
  const name = nameMatch?.[1]?.trim().replace(/\s+/g, ' ');
  return { name: name || undefined, phone };
}

function parseDate(t: string): string | undefined {
  const m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(?:at\s+)?(\d{1,2}):(\d{2}))?/);
  if (!m) return undefined;
  const [, d, mo, y, h = '0', mi = '0'] = m;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const dt = new Date(Date.UTC(year, Number(mo) - 1, Number(d), Number(h) - 3, Number(mi))); // EAT = UTC+3
  return isNaN(dt.getTime()) ? undefined : dt.toISOString();
}

export function parseMoneySms(raw: string): ParsedPayment | null {
  const t = raw.replace(/\s+/g, ' ').trim();
  const amount = parseAmount(t);
  if (!amount) return null;
  const { name, phone } = parsePayer(t);
  return {
    amount,
    method: detectMethod(t),
    reference: parseReference(t),
    payerName: name,
    payerPhone: phone,
    receivedAt: parseDate(t),
    raw,
  };
}

/** Splits a block of pasted text into individual messages (blank lines or provider headers). */
export function splitMessages(block: string): string[] {
  return block
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 10);
}
