// Venue check-in logic with no browser or backend in it, so it can be tested and reused offline.
// The phone keeps the guest list and a queue of scans; the queue is replayed to the backend when online.

/** Card codes use this alphabet (see domain/cardCode.ts): no 0/O/1/I. New codes are 8 long with a check character. */
const CODE_RE = /^[A-Z2-9]{4,16}$/;

/**
 * Reads a card code from whatever the camera or the usher gave us: the card's link
 * (https://…/c/ABCD2345), the bare code, or the code typed in lower case with spaces.
 */
export function parseCardCode(text: string): string | null {
  const s = text.trim();
  const fromUrl = s.match(/\/c\/([A-Za-z0-9]+)\/?(?:[?#].*)?$/);
  const raw = (fromUrl ? fromUrl[1] : s).replace(/[\s-]/g, '').toUpperCase();
  return CODE_RE.test(raw) ? raw : null;
}

export interface GuestEntry {
  cardId: string;
  code: string;
  guestName: string;
  /** The guest's phone, so the usher can find them by number. */
  phone?: string;
  headcount: number;
  checkedIn: number; // as last heard from the backend
}

export interface PendingScan {
  id: string; // op id, sent to the backend so a replay is not counted twice
  code: string;
  people: number;
  at: string; // ISO time of the scan
}

export interface DoneScan extends PendingScan {
  guestName: string;
  synced: boolean;
}

export type ScanVerdict =
  | { kind: 'unknown'; code: string }
  | { kind: 'ok'; guest: GuestEntry; inside: number; left: number }
  | { kind: 'full'; guest: GuestEntry; inside: number };

/** People already in on this card, counting scans not yet synced. */
export function insideCount(guest: GuestEntry, pending: PendingScan[]): number {
  return guest.checkedIn + pending.filter((p) => p.code === guest.code).reduce((s, p) => s + p.people, 0);
}

/** What the usher should see after scanning a code. */
export function verdict(code: string, guests: Map<string, GuestEntry>, pending: PendingScan[]): ScanVerdict {
  const guest = guests.get(code);
  if (!guest) return { kind: 'unknown', code };
  const inside = insideCount(guest, pending);
  const left = guest.headcount - inside;
  return left > 0 ? { kind: 'ok', guest, inside, left } : { kind: 'full', guest, inside };
}

/** Headcount for the top of the page: people in, and seats on all cards. */
export function arrivals(guests: GuestEntry[], pending: PendingScan[]) {
  const pendingPeople = pending.reduce((s, p) => s + p.people, 0);
  return {
    inside: guests.reduce((s, g) => s + g.checkedIn, 0) + pendingPeople,
    expected: guests.reduce((s, g) => s + g.headcount, 0),
    cardsUsed: guests.filter((g) => insideCount(g, pending) > 0).length,
    cards: guests.length,
  };
}

/** Op ids: unique per phone and scan, sortable by time. */
export function newOpId(now = Date.now()): string {
  const rand = crypto.getRandomValues(new Uint8Array(6));
  return `ci_${now.toString(36)}_${Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
