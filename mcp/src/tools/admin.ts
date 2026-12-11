import { z } from 'zod';
import { audit, list, loadEvent, requireSuperAdmin, ToolError, type Ctx } from '../context';
import { eventId, tool } from './types';

function api(ctx: Ctx) {
  if (!ctx.api) throw new ToolError('The Pledges API is not configured (PLEDGES_API_URL). Integration keys are kept by the server/ service.');
  return ctx.api;
}

export const adminTools = [
  tool({
    name: 'admin_list_all_events',
    tier: 'admin',
    readOnly: true,
    description: 'Super admin: every event on the platform with status, owner, committee size and credits.',
    input: { status: z.enum(['active', 'closed']).optional() },
    run: async (ctx, { status }) => {
      requireSuperAdmin(ctx);
      return (await list(ctx, 'events', null))
        .filter((e) => !status || e.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((e) => ({ id: e.id, name: e.name, type: e.type, date: e.date, status: e.status, ownerId: e.ownerId, committee: e.memberIds.length, smsCredits: e.smsCredits, whatsappCredits: e.whatsappCredits, createdAt: e.createdAt }));
    },
  }),

  tool({
    name: 'admin_add_credits',
    tier: 'admin',
    description: 'Super admin: adds prepaid SMS and/or WhatsApp credits to an event (e.g. after the client pays).',
    input: {
      eventId,
      sms: z.number().int().min(0).max(1_000_000).default(0),
      whatsapp: z.number().int().min(0).max(1_000_000).default(0),
      note: z.string().optional().describe('E.g. the payment reference, kept in the audit log.'),
    },
    run: async (ctx, { eventId, sms, whatsapp, note }) => {
      requireSuperAdmin(ctx);
      if (!sms && !whatsapp) throw new ToolError('Give sms or whatsapp credits to add.');
      const ev = await loadEvent(ctx, eventId);
      const next = { smsCredits: ev.smsCredits + sms, whatsappCredits: ev.whatsappCredits + whatsapp };
      await ctx.store.update('events', eventId, next);
      await audit(ctx, eventId, 'add_credits', `+${sms} SMS, +${whatsapp} WhatsApp${note ? ` (${note})` : ''}`);
      return { ok: true, ...next };
    },
  }),

  tool({
    name: 'admin_set_event_status',
    tier: 'admin',
    description: 'Super admin: closes an event (read-only for its committee) or reopens it.',
    input: { eventId, status: z.enum(['active', 'closed']) },
    run: async (ctx, { eventId, status }) => {
      requireSuperAdmin(ctx);
      const ev = await loadEvent(ctx, eventId);
      if (ev.status === status) return { ok: true, unchanged: true, status };
      await ctx.store.update('events', eventId, { status });
      await audit(ctx, eventId, status === 'closed' ? 'close_event' : 'reopen_event', ev.name);
      return { ok: true, status };
    },
  }),

  tool({
    name: 'admin_list_integrations',
    tier: 'admin',
    readOnly: true,
    description: 'Super admin: shows which integration keys (SMS gateway, WhatsApp, payments) are set. Values are masked to the last 4 characters.',
    input: {},
    run: async (ctx) => {
      requireSuperAdmin(ctx);
      return api(ctx)('/admin/integrations');
    },
  }),

  tool({
    name: 'admin_set_integration_key',
    tier: 'admin',
    description:
      'Super admin: saves integration keys, encrypted by the Pledges server. Needs a fresh 6-digit authenticator (2FA) code. ' +
      'Fields: sms = apiKey, secretKey, senderId, endpoint; whatsapp = accessToken, phoneNumberId, verifyToken; payments = clientId, clientSecret. ' +
      'Keys pass through this conversation, so prefer the Admin page in the web app when you can.',
    input: {
      provider: z.enum(['sms', 'whatsapp', 'payments']),
      fields: z.record(z.string(), z.string().min(1)),
      otp: z.string().regex(/^\d{6}$/).describe('6-digit code from your authenticator app.'),
    },
    run: async (ctx, { provider, fields, otp }) => {
      requireSuperAdmin(ctx);
      return api(ctx)(`/admin/integrations/${provider}`, { method: 'PUT', body: fields, otp });
    },
  }),
];
