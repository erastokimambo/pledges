// An event's life after the day: it stays active until 3 months after its date, then the owner is reminded
// to archive it (never automatic). Archived = status 'closed': read-only, off the active list, restorable.
// Who manages an event (owner, managers, super admins), and turning a typed venue location into a map link.
// The database enforces the same rules (supabase/migrations/*_archive_managers_wishes.sql).

import type { EventDoc, MemberDoc } from './types';

/** Months an event stays active after its date. */
export const ACTIVE_MONTHS_AFTER = 3;

/** YYYY-MM-DD of the last active day (date + 3 months), or null when the event has no date. */
export function archiveDueOn(eventDate?: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(eventDate ?? '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1 + ACTIVE_MONTHS_AFTER, Number(m[3])];
  // Like Postgres' date + interval '3 months': the 31st of a short month becomes its last day.
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const due = new Date(Date.UTC(y, mo, Math.min(d, last)));
  return due.toISOString().slice(0, 10);
}

/** Today in Tanzania (UTC+3), as YYYY-MM-DD. */
export const todayTz = (now = new Date()) => new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);

export const isArchived = (e?: Pick<EventDoc, 'status'> | null) => e?.status === 'closed';

/** Still active, and 3 months have passed since the event: time to remind the owner to archive it. */
export function archiveDue(e: Pick<EventDoc, 'status' | 'date'> | null | undefined, today = todayTz()): boolean {
  if (!e || isArchived(e)) return false;
  const due = archiveDueOn(e.date);
  return !!due && due <= today;
}

export const isManagerRow = (m: Pick<MemberDoc, 'role' | 'roles'>) => m.role === 'manager' || !!m.roles?.includes('manager');

/** The owner, a manager or a super admin: may change the committee, the event's details, and archive it. */
export function canManage(
  e: Pick<EventDoc, 'ownerId' | 'id'> | null | undefined,
  members: Pick<MemberDoc, 'userId' | 'role' | 'roles' | 'eventId'>[],
  user: { uid: string; superAdmin?: boolean } | null | undefined,
): boolean {
  if (!e || !user) return false;
  if (user.superAdmin || e.ownerId === user.uid) return true;
  return members.some((m) => m.eventId === e.id && m.userId === user.uid && isManagerRow(m));
}

/**
 * A venue location as typed into the event: a map link (https; http is upgraded), GPS coordinates
 * ("-6.8161, 39.2803") or a place name. Returns an https link, '' for nothing, or null when it can't be one.
 */
export function mapsLink(input: string): string | null {
  const s = input.trim();
  if (!s) return '';
  const coords = /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(s);
  if (coords) {
    const [lat, lng] = [Number(coords[1]), Number(coords[2])];
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  if (/^https?:\/\//i.test(s)) {
    if (/\s/.test(s)) return null;
    try {
      const u = new URL(s);
      u.protocol = 'https:';
      return u.toString();
    } catch { return null; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:]+,/.test(s)) return null; // javascript:, data:, tel: …
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s)}`;
}
