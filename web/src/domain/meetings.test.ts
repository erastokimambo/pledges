import { describe, it, expect } from 'vitest';
import { meetingIcs, meetingShareText, monthGrid, openActions, splitMeetings, videoKind } from './meetings';
import type { MeetingDoc } from './types';

const m = (id: string, startsAt: string, extra: Partial<MeetingDoc> = {}): MeetingDoc => ({
  id, eventId: 'e', title: `Kikao ${id}`, startsAt, place: '', agenda: '', minutes: '', status: 'scheduled',
  attendeeIds: [], actions: [], createdAt: startsAt, ...extra,
});

describe('meetings', () => {
  const now = new Date('2027-01-10T12:00:00Z');

  it('puts upcoming meetings first, soonest first, and past ones newest first', () => {
    const list = [
      m('a', '2027-01-20T15:00:00Z'), m('b', '2027-01-12T15:00:00Z'),
      m('c', '2027-01-01T15:00:00Z', { status: 'held' }), m('d', '2027-01-05T15:00:00Z', { status: 'held' }),
      m('e', '2027-01-15T15:00:00Z', { status: 'cancelled' }),
    ];
    const { upcoming, past } = splitMeetings(list, now);
    expect(upcoming.map((x) => x.id)).toEqual(['b', 'a']);
    expect(past.map((x) => x.id)).toEqual(['e', 'd', 'c']);
  });

  it('lists open action items by due date, skipping done and cancelled', () => {
    const list = [
      m('a', '2027-01-01T15:00:00Z', { actions: [
        { id: '1', text: 'Lipa ukumbi', due: '2027-02-01', done: false },
        { id: '2', text: 'Done one', done: true },
        { id: '3', text: 'No date', done: false },
      ] }),
      m('b', '2027-01-02T15:00:00Z', { actions: [{ id: '4', text: 'Kadi', due: '2027-01-15', done: false }] }),
      m('c', '2027-01-03T15:00:00Z', { status: 'cancelled', actions: [{ id: '5', text: 'x', done: false }] }),
    ];
    expect(openActions(list).map((a) => a.id)).toEqual(['4', '1', '3']);
  });

  it('builds a calendar file', () => {
    const ics = meetingIcs(m('a', '2027-01-20T15:00:00Z', { place: 'Ukumbi, Mbezi', agenda: 'Bajeti\nKadi' }), 'Harusi', now);
    expect(ics).toContain('DTSTART:20270120T150000Z');
    expect(ics).toContain('DTEND:20270120T170000Z');
    expect(ics).toContain('LOCATION:Ukumbi\\, Mbezi');
    expect(ics).toContain('DESCRIPTION:Bajeti\\nKadi');
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
  });

  it('builds the WhatsApp text', () => {
    const text = meetingShareText(m('a', '2027-01-20T15:00:00Z', { place: 'Nyumbani', agenda: 'Bajeti' }), 'Harusi', 'Jumatano 20 Jan, 18:00',
      { when: 'Lini', where: 'Wapi', agenda: 'Ajenda' });
    expect(text).toBe('*Kikao a* · Harusi\nLini: Jumatano 20 Jan, 18:00\nWapi: Nyumbani\n\nAjenda:\nBajeti');
  });
});

describe('meeting video links and calendar', () => {
  it('names the video service of a link', () => {
    expect(videoKind('https://meet.google.com/abc-defg-hij')).toBe('meet');
    expect(videoKind('https://us02web.zoom.us/j/123')).toBe('zoom');
    expect(videoKind('https://teams.microsoft.com/l/x')).toBe('teams');
    expect(videoKind('https://example.com/call')).toBe('other');
    expect(videoKind('meet.google.com/abc')).toBeNull();
    expect(videoKind('javascript:alert(1)')).toBeNull();
    expect(videoKind('')).toBeNull();
  });
  it('lays a month out in Monday-first weeks', () => {
    const w = monthGrid(new Date('2026-12-15T12:00:00'));
    expect(w[0][0]).toBe('2026-11-30'); // 1 Dec 2026 is a Tuesday
    expect(w.every((x) => x.length === 7)).toBe(true);
    expect(w.flat()).toContain('2026-12-31');
    expect(w[w.length - 1][6]).toBe('2027-01-03');
  });
});
