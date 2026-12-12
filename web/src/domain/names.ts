// First and last names. The account keeps both, plus the full name that every screen shows.

export interface NameParts { first: string; last: string }

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "Neema  Daudi Mushi" -> first "Neema", last "Daudi Mushi". One word is a first name only. */
export function splitName(full: string): NameParts {
  const t = tidy(full);
  const i = t.indexOf(' ');
  return i < 0 ? { first: t, last: '' } : { first: t.slice(0, i), last: t.slice(i + 1) };
}

/** First and last name joined the way the app shows it. */
export function joinName(first: string, last: string): string {
  return tidy(`${tidy(first)} ${tidy(last)}`);
}

/** What the account stores in its profile: first_name, last_name and the full name. */
export function nameFields(first: string, last = ''): { name: string; first_name: string; last_name: string } {
  // A single full name (the profile menu's "Edit name") is split at the first space.
  const p = last.trim() ? { first: tidy(first), last: tidy(last) } : splitName(first);
  return { name: joinName(p.first, p.last), first_name: p.first, last_name: p.last };
}

/** Sign-up steps for a new account by mobile number, in order. */
export const SIGNUP_STEPS = ['number', 'code', 'first', 'last', 'email'] as const;
export type SignupStep = (typeof SIGNUP_STEPS)[number];
