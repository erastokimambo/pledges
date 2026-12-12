// The phone's own copy of the guest list and its queue of scans, kept in localStorage per event.
// Scans are queued first and sent after, so check-in works with no signal at the venue and nothing is lost
// if the page is closed. The backend ignores a scan id it has seen, so sending twice is safe.

import type { DataStore } from '../data/repo';
import type { CardDoc } from '../domain/types';
import type { DoneScan, GuestEntry, PendingScan } from '../domain/checkin';

const key = (eventId: string, what: string) => `pledges-checkin-${eventId}-${what}`;

function read<T>(k: string, fallback: T): T {
  try { const raw = localStorage.getItem(k); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function write(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ }
}

export const toGuest = (c: CardDoc, phone?: string): GuestEntry => ({
  cardId: c.id, code: c.code, guestName: c.guestName ?? '', headcount: c.headcount, checkedIn: c.checkedIn ?? 0, ...(phone ? { phone } : {}),
});

export const loadGuests = (eventId: string) => read<GuestEntry[]>(key(eventId, 'guests'), []);
export const saveGuests = (eventId: string, g: GuestEntry[]) => write(key(eventId, 'guests'), g);
export const loadPending = (eventId: string) => read<PendingScan[]>(key(eventId, 'queue'), []);
export const savePending = (eventId: string, q: PendingScan[]) => write(key(eventId, 'queue'), q);
export const loadRecent = (eventId: string) => read<DoneScan[]>(key(eventId, 'recent'), []);
export const saveRecent = (eventId: string, r: DoneScan[]) => write(key(eventId, 'recent'), r.slice(0, 50));

/**
 * Sends queued scans in order. Stops at the first network failure (still offline) and keeps the rest.
 * A scan the backend refuses for good (closed event, no access) is dropped and reported.
 */
export async function flushQueue(
  store: DataStore,
  eventId: string,
  onSent: (scan: PendingScan, checkedIn: number | undefined) => void,
): Promise<{ sent: number; refused: string[]; offline: boolean }> {
  let sent = 0;
  const refused: string[] = [];
  for (;;) {
    // Re-read each time: the usher may scan more while we wait on the network.
    const scan = loadPending(eventId)[0];
    if (!scan) break;
    try {
      const r = await store.checkIn!(scan);
      savePending(eventId, loadPending(eventId).filter((p) => p.id !== scan.id));
      onSent(scan, r.checkedIn);
      sent++;
      continue;
    } catch (e) {
      const err = e as { code?: string; message?: string };
      // Postgres refusals (42501 no access / closed, 22023 bad input) will never succeed: drop them.
      if (err.code === '42501' || err.code === '22023') refused.push(err.message ?? scan.code);
      else return { sent, refused, offline: true };
    }
    savePending(eventId, loadPending(eventId).filter((p) => p.id !== scan.id));
  }
  return { sent, refused, offline: false };
}
