// Cleaning sign-in codes people paste or type: "089 219", "0-8-9-2-1-9" and
// "089219 is your Pledges code" all become "089219".

export const CODE_LENGTH = 6;

export function cleanCode(raw: string, length = CODE_LENGTH): string {
  const s = raw.trim();
  // A code inside a sentence: take the first run of exactly `length` digits.
  const inText = new RegExp(`(?:^|\\D)(\\d{${length}})(?!\\d)`).exec(s);
  if (/[a-z]{2,}/i.test(s) && inText) return inText[1];
  return s.replace(/[\s.\-–·]/g, '').replace(/\D/g, '').slice(0, length);
}
