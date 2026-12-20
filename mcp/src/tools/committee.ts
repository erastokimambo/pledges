import { z } from 'zod';
import { memberId } from '../../../web/src/data/repo';
import { normalizePhone } from '../../../web/src/domain/phone';
import { audit, list, loadEvent, loadOpenEvent, ToolError } from '../context';
import { eventId, tool } from './types';

// 'manager' can do what the owner does (committee, event details, archive); the database enforces who may change the committee.
const ROLES = ['manager', 'chairperson', 'treasurer', 'secretary', 'member'] as const;

export const committeeTools = [
  tool({
    name: 'list_committee',
    tier: 'committee',
    readOnly: true,
    description: 'Lists the event committee with member ids and roles. "joined" is false until the invited person signs in with that phone number or email.',
    input: { eventId },
    run: async (ctx, { eventId }) => {
      const ev = await loadEvent(ctx, eventId);
      const custom = new Map((ev.customRoles ?? []).map((r) => [r.id, r.name]));
      return (await list(ctx, 'members', eventId)).map((m) => ({
        memberId: m.id, name: m.name, phone: m.phone || undefined, email: m.email || undefined,
        role: m.role, roles: (m.roles?.length ? m.roles : [m.role]).map((r) => custom.get(r) ?? r), joined: !!m.userId,
      }));
    },
  }),

  tool({
    name: 'invite_member',
    tier: 'committee',
    description: 'Invites someone to the committee by mobile number (preferred) or email. They join when they sign in to Velaro Events with that number or confirmed email. Send them the app link yourself, or ask the person to.',
    input: {
      eventId,
      phone: z.string().optional().describe('Mobile number, e.g. 0754 123 456.'),
      email: z.string().email().optional(),
      name: z.string().min(1),
      role: z.enum(ROLES).default('member'),
      moreRoles: z.array(z.enum(ROLES)).optional().describe('Other built-in roles this person also holds.'),
    },
    run: async (ctx, { eventId, phone, email, name, role, moreRoles }) => {
      await loadOpenEvent(ctx, eventId);
      if (!phone && !email) throw new ToolError('Give a phone number or an email.');
      const tel = phone ? normalizePhone(phone) : '';
      if (phone && !tel) throw new ToolError(`${phone} is not a valid mobile number.`);
      const e = tel ? '' : email!.toLowerCase();
      const key = tel || e;
      const existing = await list(ctx, 'members', eventId);
      if (existing.some((m) => (tel && m.phone === tel) || (e && m.email === e))) throw new ToolError(`${key} is already on the committee.`);
      const roles = [role, ...(moreRoles ?? []).filter((r) => r !== role)];
      await ctx.store.create('members', { id: memberId(eventId, key), eventId, email: e, phone: tel || '', name, role, roles });
      await audit(ctx, eventId, 'invite_member', `${key} as ${roles.join(', ')}`);
      return { ok: true, invited: key, roles, appUrl: ctx.appUrl };
    },
  }),

  tool({
    name: 'remove_member',
    tier: 'committee',
    destructive: true,
    description: 'Removes someone from the committee (by memberId, phone or email). The owner cannot be removed.',
    input: { eventId, memberId: z.string().optional(), phone: z.string().optional(), email: z.string().email().optional() },
    run: async (ctx, { eventId, memberId: id, phone, email }) => {
      const ev = await loadOpenEvent(ctx, eventId);
      const tel = phone ? normalizePhone(phone) : null;
      const e = email?.toLowerCase();
      const m = (await list(ctx, 'members', eventId)).find((x) => (id && x.id === id) || (tel && x.phone === tel) || (e && x.email === e));
      if (!m) throw new ToolError('That person is not on the committee.');
      if (m.role === 'owner') throw new ToolError('The event owner cannot be removed.');
      await ctx.store.remove('members', m.id);
      if (m.userId) await ctx.store.update('events', eventId, { memberIds: ev.memberIds.filter((x) => x !== m.userId) });
      await audit(ctx, eventId, 'remove_member', m.phone || m.email);
      return { ok: true, removed: m.name };
    },
  }),
];
