// Smart matching: phone number first, then name, then amount.
// A clear match is applied automatically; anything uncertain goes to review.

import type { ContactDoc, PledgeDoc, PaymentDoc } from './types';
import { normalizePhone } from './phone';

export interface MatchResult {
  contactId?: string;
  pledgeId?: string;
  status: 'matched' | 'review' | 'unmatched';
  reason: string;
}

function tokens(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
}

/** Share of the shorter name's words that appear in the other name (0..1). */
export function nameScore(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const hits = short.filter((w) => long.includes(w)).length;
  return hits / short.length;
}

/** Number of whole words two names share. One shared word ("Peter") is never enough to auto-match. */
function sharedWords(a: string, b: string): number {
  const tb = tokens(b);
  return tokens(a).filter((w) => tb.includes(w)).length;
}

export function outstanding(pledge: PledgeDoc, payments: PaymentDoc[]): number {
  const paid = payments.filter((p) => p.pledgeId === pledge.id).reduce((s, p) => s + p.amount, 0);
  return pledge.amount - paid;
}

export function matchPayment(
  p: { amount: number; payerName?: string; payerPhone?: string },
  contacts: ContactDoc[],
  pledges: PledgeDoc[],
  payments: PaymentDoc[],
): MatchResult {
  const pledgeFor = (contactId: string) => {
    const ps = pledges.filter((x) => x.contactId === contactId);
    // Prefer the pledge that still has the largest balance.
    return ps.sort((a, b) => outstanding(b, payments) - outstanding(a, payments))[0];
  };

  // 1. Phone number: one contact with that number is a confident match.
  const phone = normalizePhone(p.payerPhone);
  if (phone) {
    const byPhone = contacts.filter((c) => c.phone === phone);
    if (byPhone.length === 1) {
      const pl = pledgeFor(byPhone[0].id);
      return { contactId: byPhone[0].id, pledgeId: pl?.id, status: 'matched', reason: 'phone' };
    }
  }

  // 2. Name: a strong, unique name match.
  if (p.payerName) {
    const scored = contacts
      .map((c) => ({ c, s: nameScore(p.payerName!, c.name) }))
      .filter((x) => x.s >= 0.5)
      .sort((a, b) => b.s - a.s);
    if (scored.length) {
      const top = scored[0];
      const unique = scored.length === 1 || scored[1].s < top.s;
      const pl = pledgeFor(top.c.id);
      if (top.s === 1 && unique && sharedWords(p.payerName!, top.c.name) >= 2) return { contactId: top.c.id, pledgeId: pl?.id, status: 'matched', reason: 'name' };
      return { contactId: top.c.id, pledgeId: pl?.id, status: 'review', reason: 'partial name' };
    }
  }

  // 3. Amount: exactly one open pledge with that balance is a suggestion only.
  const byAmount = pledges.filter((pl) => outstanding(pl, payments) === p.amount);
  if (byAmount.length === 1) {
    return { contactId: byAmount[0].contactId, pledgeId: byAmount[0].id, status: 'review', reason: 'amount' };
  }
  return { status: 'unmatched', reason: 'no match' };
}

export function isDuplicateReference(reference: string | undefined, payments: PaymentDoc[]): boolean {
  if (!reference) return false;
  return payments.some((p) => p.reference?.toUpperCase() === reference.toUpperCase());
}
