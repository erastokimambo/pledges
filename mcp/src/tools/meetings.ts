import { z } from 'zod';
import { newId } from '../../../web/src/data/repo';
import { audit, clean, list, loadEvent, loadInEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, isoDate, tool } from './types';

const dateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'Use YYYY-MM-DDTHH:MM (Tanzania time, +03:00)');
const action = z.object({
  text: z.string().min(1),
  ownerMemberId: z.string().optional().describe('Committee member id (from list_committee) who owns it.'),
  due: isoDate.optional(),
  done: z.boolean().default(false),
});

/** Treat a time without a zone as Tanzania time (EAT, +03:00). */
const eat = (s: string) => (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? new Date(s) : new Date(`${s.length === 16 ? s + ':00' : s}+03:00`)).toISOString();

export const meetingTools = [
  tool({
    name: 'list_meetings',
    tier: 'committee',
    readOnly: true,
    description: 'Committee meetings (vikao): upcoming and past, with agenda, minutes, who came, video link and open action points.',
    input: { eventId, upcomingOnly: z.boolean().default(false) },
    run: async (ctx, { eventId, upcomingOnly }) => {
      await loadEvent(ctx, eventId);
      const now = new Date().toISOString();
      const rows = (await list(ctx, 'meetings', eventId))
        .filter((m) => !upcomingOnly || (m.startsAt >= now && m.status === 'scheduled'))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const openActions = rows.flatMap((m) => m.actions.filter((a) => !a.done).map((a) => ({ meetingId: m.id, meeting: m.title, ...a })));
      return { meetings: rows, openActions };
    },
  }),

  tool({
    name: 'add_meeting',
    tier: 'committee',
    description: 'Schedules a committee meeting (kikao). Times are Tanzania time unless they carry a zone.',
    input: {
      eventId,
      title: z.string().min(1),
      startsAt: dateTime,
      place: z.string().default(''),
      videoUrl: z.string().url().optional().describe('Zoom or Google Meet link, if people can join online.'),
      agenda: z.string().default(''),
    },
    run: async (ctx, { eventId, startsAt, ...m }) => {
      await loadOpenEvent(ctx, eventId);
      const row = await ctx.store.create('meetings', clean({
        eventId, ...m, startsAt: eat(startsAt), minutes: '', status: 'scheduled' as const, attendeeIds: [], actions: [], createdBy: ctx.user.uid,
      }));
      await audit(ctx, eventId, 'meeting', `${row.title} ${row.startsAt}`);
      return row;
    },
  }),

  tool({
    name: 'update_meeting',
    tier: 'committee',
    description: 'Changes a meeting: time, place, agenda, minutes, status (held/cancelled), who came, and action points. Lists replace the old ones.',
    input: {
      eventId,
      meetingId: z.string(),
      title: z.string().optional(),
      startsAt: dateTime.optional(),
      place: z.string().optional(),
      videoUrl: z.string().url().optional(),
      agenda: z.string().optional(),
      minutes: z.string().optional(),
      status: z.enum(['scheduled', 'held', 'cancelled']).optional(),
      attendeeMemberIds: z.array(z.string()).optional().describe('Committee member ids (from list_committee) who came.'),
      actions: z.array(action).optional(),
    },
    run: async (ctx, { eventId, meetingId, startsAt, attendeeMemberIds, actions, ...rest }) => {
      await loadOpenEvent(ctx, eventId);
      const old = await loadInEvent(ctx, 'meetings', meetingId, eventId);
      const patch = clean({
        ...rest,
        startsAt: startsAt ? eat(startsAt) : undefined,
        attendeeIds: attendeeMemberIds,
        actions: actions?.map((a, i) => clean({ id: old.actions[i]?.id ?? newId(), text: a.text, ownerId: a.ownerMemberId, due: a.due, done: a.done })),
      });
      if (!Object.keys(patch).length) throw new ToolError('Nothing to change.');
      await ctx.store.update('meetings', meetingId, patch);
      await audit(ctx, eventId, 'meeting', `${old.title}: ${Object.keys(patch).join(', ')}`);
      return { ok: true, changed: Object.keys(patch) };
    },
  }),

  tool({
    name: 'remove_meeting',
    tier: 'committee',
    destructive: true,
    description: 'Deletes a meeting and its minutes. To keep the record, set status "cancelled" with update_meeting instead.',
    input: { eventId, meetingId: z.string() },
    run: async (ctx, { eventId, meetingId }) => {
      await loadOpenEvent(ctx, eventId);
      const m = await loadInEvent(ctx, 'meetings', meetingId, eventId);
      await ctx.store.remove('meetings', meetingId);
      await audit(ctx, eventId, 'delete_meeting', m.title);
      return { ok: true };
    },
  }),
];
