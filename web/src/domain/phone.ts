// Tanzanian phone numbers in one format (+255XXXXXXXXX) so payments can be matched by number.

export function normalizePhone(input: string | undefined | null): string | null {
  if (!input) return null;
  let d = String(input).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('255') && d.length === 12) return '+' + d;
  if (d.startsWith('0') && d.length === 10) return '+255' + d.slice(1);
  if (d.length === 9 && /^[67]/.test(d)) return '+255' + d;
  return null;
}

export function formatPhone(p: string): string {
  const n = normalizePhone(p);
  if (!n) return p;
  const local = '0' + n.slice(4);
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}
