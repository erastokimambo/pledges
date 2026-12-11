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
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Michango//Pledges//SW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${m.id}@michango`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(`${m.title} · ${eventName}`)}`,
    ...(m.place ? [`LOCATION:${icsText(m.place)}`] : []),
    ...(m.agenda ? [`DESCRIPTION:${icsText(m.agenda)}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

export interface ShareLabels { when: string; where: string; agenda: string }

/** The text sent to the committee's WhatsApp group. */
export function meetingShareText(m: MeetingDoc, eventName: string, when: string, l: ShareLabels): string {
  return [
    `*${m.title}* · ${eventName}`,
    `${l.when}: ${when}`,
    ...(m.place ? [`${l.where}: ${m.place}`] : []),
    ...(m.agenda.trim() ? ['', `${l.agenda}:`, m.agenda.trim()] : []),
  ].join('\n');
}
