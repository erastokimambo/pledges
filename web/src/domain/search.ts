// One search rule for every list: each typed word must appear somewhere in the row, in any order
// ("juma hard" finds Juma Hardware), and phone numbers match by their last 9 digits whatever the format.

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** The last 9 digits of anything that looks like a phone number (0714…, +255 714…, 714…), else null. */
export function phoneKey(s: string): string | null {
  const d = s.replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : null;
}

/** Text to search a row by: its words, plus the last 9 digits of any phone number in it. */
export function haystack(parts: (string | number | null | undefined)[]): string {
  const text = parts.filter((p) => p != null && p !== '').join(' ');
  const phones = (text.match(/\+?\d[\d\s-]{7,}\d/g) ?? []).map(phoneKey).filter(Boolean);
  return fold(`${text} ${text.replace(/[\s-]/g, '')} ${phones.join(' ')}`);
}

/** True when every word of the query is somewhere in the row. A typed phone number matches by its last 9 digits. */
export function matches(query: string, hay: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const asPhone = /^[+\d\s-]+$/.test(q) ? phoneKey(q) : null;
  if (asPhone) return hay.includes(asPhone);
  return fold(q).split(/\s+/).every((w) => hay.includes(w));
}
