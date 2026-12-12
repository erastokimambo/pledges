import { z } from 'zod';
import { memberId } from '../../../web/src/data/repo';
import { audit, list, loadEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, tool } from './types';

export const committeeTools = [
  tool({
    name: 'list_committee',
    tier: 'committee',
    readOnly: true,
    description: 'Lists the event committee with roles. "joined" is false until the invited person signs in with that phone number or email.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      await loadEvent(ctx, eventId);
      return (await list(ctx, 'members', eventId)).map((m) => ({ phone: m.phone || undefined, email: m.email || undefined, name: m.name, role: m.role, roles: m.roles?.length ? m.roles : [m.role], joined: !!m.userId }));
    },
  }),

  tool({
    name: 'invite_member',
    tier: 'committee',
    description: 'Invites someone to the committee by email. They join when they sign in to Pledges with that verified email.',
    input: {
      eventId,
      email: z.string().email(),
      name: z.string().min(1),
      role: z.enum(['chairperson', 'treasurer', 'secretary', 'member']).default('member'),
    },
    run: async (ctx, { eventId, email, name, role }) => {
      await loadOpenEvent(ctx, eventId);
      const e = email.toLowerCase();
      const existing = await list(ctx, 'members', eventId);
      if (existing.some((m) => m.email === e)) throw new ToolError(`${e} is already on the committee.`);
      await ctx.store.create('members', { id: memberId(eventId, e), eventId, email: e, name, role });
      await audit(ctx, eventId, 'invite_member', `${e} as ${role}`);
      return { ok: true, invited: e, role };
    },
  }),

  tool({
    name: 'remove_member',
    tier: 'committee',
    destructive: true,
    description: 'Removes someone from the committee. The owner cannot be removed.',
    input: { eventId, email: z.string().email() },
    run: async (ctx, { eventId, email }) => {
      const ev = await loadOpenEvent(ctx, eventId);
      const e = email.toLowerCase();
      const m = (await list(ctx, 'members', eventId)).find((x) => x.email === e);
      if (!m) throw new ToolError(`${e} is not on the committee.`);
      if (m.role === 'owner') throw new ToolError('The event owner cannot be removed.');
      await ctx.store.remove('members', m.id);
      if (m.userId) await ctx.store.update('events', eventId, { memberIds: ev.memberIds.filter((id) => id !== m.userId) });
      await audit(ctx, eventId, 'remove_member', e);
      return { ok: true, removed: e };
    },
  }),
];
