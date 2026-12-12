// Invitation card codes, made like bank card numbers: the last character is a check character,
// so a typo is caught on the spot, before any lookup (Luhn mod 32, the same idea as card numbers' last digit).
// 8 characters from 32 that can't be mixed up (no 0/O, 1/I), shown as two groups: K7QM 4RTX.

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;
const N = CODE_ALPHABET.length;

/** The check character for the first 7 characters (Luhn mod N). */
export function checkChar(body: string): string {
  let sum = 0;
  let double = true; // the check character goes on the right, so the rightmost body character is doubled
  for (let i = body.length - 1; i >= 0; i--) {
    let v = CODE_ALPHABET.indexOf(body[i]);
    if (v < 0) throw new Error('bad character');
    if (double) { v *= 2; v = Math.floor(v / N) + (v % N); }
    sum += v;
    double = !double;
  }
  return CODE_ALPHABET[(N - (sum % N)) % N];
}

/** A new random card code, 7 random characters plus the check character. */
export function makeCardCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const body = Array.from(random(CODE_LENGTH - 1), (b) => CODE_ALPHABET[b % N]).join('');
  return body + checkChar(body);
}

/** True when the code has 8 allowed characters and its check character matches. */
export function cardCodeOk(code: string): boolean {
  if (code.length !== CODE_LENGTH || [...code].some((c) => !CODE_ALPHABET.includes(c))) return false;
  return checkChar(code.slice(0, -1)) === code.slice(-1);
}

/** Keeps only characters a code can have, upper-cased; drops 0, O, 1, I and anything else. */
export const cleanCardCode = (s: string) => [...s.toUpperCase()].filter((c) => CODE_ALPHABET.includes(c)).join('').slice(0, CODE_LENGTH);

/** K7QM4RTX -> K7QM 4RTX */
export const formatCardCode = (code: string) => (code.length === CODE_LENGTH ? `${code.slice(0, 4)} ${code.slice(4)}` : code);
