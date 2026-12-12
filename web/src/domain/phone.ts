// Phone numbers in one format (+<country code><number>, E.164) so payments can be matched by number.
// Tanzania is the default: 0754 123 456, 754 123 456, 255754123456, +255 754 123 456 and 00255… all mean the same number.
// Other countries: pick the country, or type the number with + or 00 in front.

export interface Country { iso: string; dial: string; name: string; flag: string; len: [number, number] }

// Nearby and common countries first; national lengths without the leading 0.
export const COUNTRIES: Country[] = [
  { iso: 'TZ', dial: '255', name: 'Tanzania', flag: '🇹🇿', len: [9, 9] },
  { iso: 'KE', dial: '254', name: 'Kenya', flag: '🇰🇪', len: [9, 9] },
  { iso: 'UG', dial: '256', name: 'Uganda', flag: '🇺🇬', len: [9, 9] },
  { iso: 'RW', dial: '250', name: 'Rwanda', flag: '🇷🇼', len: [9, 9] },
  { iso: 'BI', dial: '257', name: 'Burundi', flag: '🇧🇮', len: [8, 8] },
  { iso: 'CD', dial: '243', name: 'DR Congo', flag: '🇨🇩', len: [9, 9] },
  { iso: 'ZM', dial: '260', name: 'Zambia', flag: '🇿🇲', len: [9, 9] },
  { iso: 'MW', dial: '265', name: 'Malawi', flag: '🇲🇼', len: [9, 9] },
  { iso: 'MZ', dial: '258', name: 'Mozambique', flag: '🇲🇿', len: [9, 9] },
  { iso: 'SS', dial: '211', name: 'South Sudan', flag: '🇸🇸', len: [9, 9] },
  { iso: 'ET', dial: '251', name: 'Ethiopia', flag: '🇪🇹', len: [9, 9] },
  { iso: 'SO', dial: '252', name: 'Somalia', flag: '🇸🇴', len: [7, 9] },
  { iso: 'ZA', dial: '27', name: 'South Africa', flag: '🇿🇦', len: [9, 9] },
  { iso: 'NG', dial: '234', name: 'Nigeria', flag: '🇳🇬', len: [10, 10] },
  { iso: 'OM', dial: '968', name: 'Oman', flag: '🇴🇲', len: [8, 8] },
  { iso: 'AE', dial: '971', name: 'United Arab Emirates', flag: '🇦🇪', len: [8, 9] },
  { iso: 'SA', dial: '966', name: 'Saudi Arabia', flag: '🇸🇦', len: [9, 9] },
  { iso: 'QA', dial: '974', name: 'Qatar', flag: '🇶🇦', len: [8, 8] },
  { iso: 'IN', dial: '91', name: 'India', flag: '🇮🇳', len: [10, 10] },
  { iso: 'CN', dial: '86', name: 'China', flag: '🇨🇳', len: [11, 11] },
  { iso: 'GB', dial: '44', name: 'United Kingdom', flag: '🇬🇧', len: [10, 10] },
  { iso: 'DE', dial: '49', name: 'Germany', flag: '🇩🇪', len: [10, 11] },
  { iso: 'NL', dial: '31', name: 'Netherlands', flag: '🇳🇱', len: [9, 9] },
  { iso: 'SE', dial: '46', name: 'Sweden', flag: '🇸🇪', len: [7, 9] },
  { iso: 'US', dial: '1', name: 'United States / Canada', flag: '🇺🇸', len: [10, 10] },
];

export const DEFAULT_COUNTRY = 'TZ';
const byIso = new Map(COUNTRIES.map((c) => [c.iso, c]));
export const country = (iso: string = DEFAULT_COUNTRY): Country => byIso.get(iso) ?? byIso.get(DEFAULT_COUNTRY)!;

/** The country whose code starts these international digits (longest code wins). */
export function countryOfDigits(d: string): Country | undefined {
  for (const n of [3, 2, 1]) {
    const c = COUNTRIES.find((x) => x.dial === d.slice(0, n));
    if (c) return c;
  }
  return undefined;
}

function national(c: Country, rest: string): string | null {
  if (rest.startsWith('0')) rest = rest.slice(1); // "+255 0754…" and "0754…" both work
  if (rest.length < c.len[0] || rest.length > c.len[1]) return null;
  if (c.iso === 'TZ' && !/^[67]/.test(rest)) return null; // Tanzanian mobiles start 6 or 7
  return '+' + c.dial + rest;
}

/**
 * One phone format: +<code><number>, or null when it can't be a phone number.
 * `defaultIso` is the country assumed when no code is typed (Tanzania unless the person picked another).
 */
export function normalizePhone(input: string | undefined | null, defaultIso: string = DEFAULT_COUNTRY): string | null {
  if (!input) return null;
  const raw = String(input).trim();
  let d = raw.replace(/[^\d+]/g, '');
  const intl = d.startsWith('+') || d.startsWith('00');
  d = d.replace(/^\+/, '').replace(/^00/, '');
  if (!/^\d+$/.test(d)) return null;
  const home = country(defaultIso);

  if (intl) {
    const c = countryOfDigits(d);
    if (c) return national(c, d.slice(c.dial.length));
    return d.length >= 8 && d.length <= 15 ? '+' + d : null; // a country not in our list: keep it as typed
  }
  // No + : the picked country's own number, or its code typed without + (255754…).
  const own = national(home, d);
  if (own) return own;
  if (d.startsWith(home.dial)) return national(home, d.slice(home.dial.length));
  // A Tanzanian default still takes a full number from a nearby country typed without + (254712…).
  const c = countryOfDigits(d);
  if (c && c.iso !== home.iso && d.length - c.dial.length >= c.len[0]) return national(c, d.slice(c.dial.length));
  return null;
}

/** Splits a stored number into its country and the national part, for showing in the phone field. */
export function splitPhone(e164: string): { country: Country; rest: string } | null {
  if (!e164.startsWith('+')) return null;
  const c = countryOfDigits(e164.slice(1));
  return c ? { country: c, rest: e164.slice(1 + c.dial.length) } : null;
}

const group = (s: string) => s.replace(/(\d{3})(?=\d{3,})/g, '$1 ').trim();

/** Tanzanian numbers the local way (0754 123 456); others with their code (+254 712 345 678). */
export function formatPhone(p: string): string {
  const n = normalizePhone(p);
  if (!n) return p;
  const s = splitPhone(n);
  if (s?.country.iso === 'TZ') {
    const local = '0' + s.rest;
    return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  }
  if (s) return `+${s.country.dial} ${group(s.rest)}`;
  return n;
}
