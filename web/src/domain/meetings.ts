// Committee meeting helpers with no UI in them: ordering, open action items, calendar file and share text.

import type { MeetingAction, MeetingDoc } from './types';

/** Upcoming meetings soonest first, then past ones newest first. */
export function splitMeetings(meetings: MeetingDoc[], now = new Date()) {
  const t = now.getTime();
  const upcoming = meetings
    .filter((m) => m.status === 'scheduled' && new Date(m.startsAt).getTime() >= t - 3 * 3600_000)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = meetings.filter((m) => !upcoming.includes(m)).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return { upcoming, past };
}

/** Action items not yet done, across meetings, earliest due first (no due date last). */
export function openActions(meetings: MeetingDoc[]): (MeetingAction & { meeting: MeetingDoc })[] {
  return meetings
    .filter((m) => m.status !== 'cancelled')
    .flatMap((m) => (m.actions ?? []).filter((a) => !a.done && a.text.trim()).map((a) => ({ ...a, meeting: m })))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
}

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** An .ics calendar file for one meeting (two hours long by default). */
export function meetingIcs(m: MeetingDoc, eventName: string, now = new Date()): string {
  const start = new Date(m.startsAt);
  const end = new Date(start.getTime() + 2 * 3600_000);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Velaro Events//Velaro Events//SW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${m.id}@velaro-events`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`${m.title} · ${eventName}`)}`,
    ...(m.place || m.videoUrl ? [`LOCATION:${icsText(m.place || m.videoUrl!)}`] : []),
    ...(m.videoUrl ? [`URL:${m.videoUrl}`] : []),
    ...(m.agenda || m.videoUrl ? [`DESCRIPTION:${icsText([m.videoUrl, m.agenda].filter(Boolean).join('\n\n'))}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

export interface ShareLabels { when: string; where: string; agenda: string; join?: string }

/** The text sent to the committee's WhatsApp group. */
export function meetingShareText(m: MeetingDoc, eventName: string, when: string, l: ShareLabels): string {
  return [
    `*${m.title}* · ${eventName}`,
    `${l.when}: ${when}`,
    ...(m.place ? [`${l.where}: ${m.place}`] : []),
    ...(m.videoUrl ? [`${l.join ?? 'Join'}: ${m.videoUrl}`] : []),
    ...(m.agenda.trim() ? ['', `${l.agenda}:`, m.agenda.trim()] : []),
  ].join('\n');
}

/** Which video service a link belongs to, for its name and icon. Null when it isn't a web link. */
export function videoKind(url?: string): 'zoom' | 'meet' | 'teams' | 'other' | null {
  if (!url) return null;
  let host: string;
  try { const u = new URL(url.trim()); if (!/^https?:$/.test(u.protocol)) return null; host = u.hostname.toLowerCase(); } catch { return null; }
  if (host === 'zoom.us' || host.endsWith('.zoom.us')) return 'zoom';
  if (host === 'meet.google.com') return 'meet';
  if (host.endsWith('teams.microsoft.com') || host.endsWith('teams.live.com')) return 'teams';
  return 'other';
}

/** Monday-first weeks covering the month of `month` (any day in it), as YYYY-MM-DD strings in local time. */
export function monthGrid(month: Date): string[][] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const weeks: string[][] = [];
  const d = new Date(start);
  do {
    const w: string[] = [];
    for (let i = 0; i < 7; i++) { w.push(localDay(d)); d.setDate(d.getDate() + 1); }
    weeks.push(w);
  } while (d.getMonth() === month.getMonth());
  return weeks;
}

/** YYYY-MM-DD of a moment in the phone's own time zone. */
export function localDay(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
