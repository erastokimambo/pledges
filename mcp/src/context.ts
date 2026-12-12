// What every tool gets: the signed-in user and a DataStore acting as that user.
// Security lives in the database's Row-Level Security (supabase/migrations), enforced on every read
// and write because the store is signed in as the user (never with admin credentials).
// The checks here repeat the main rules so that tools fail early with a clear message.

import type { DataStore } from '../../web/src/data/repo';
import type { CollectionMap, CollectionName, EventDoc } from '../../web/src/domain/types';
import { textCardLink } from '../../web/src/domain/links';

export interface McpUser {
  uid: string;
  email: string; // '' for accounts that sign in by phone only
  phone: string; // +255..., '' for email accounts
  name: string;
  emailVerified: boolean;
  /** A confirmed email, or a phone number proved with a texted code (as in the database rules). */
  verified: boolean;
  superAdmin: boolean;
}

export interface Ctx {
  store: DataStore;
  user: McpUser;
  /** Public web app address, for guest card links. */
  appUrl: string;
  /** Short domain for card links inside SMS/WhatsApp texts (PLEDGES_SHORT_URL), e.g. michango.co.tz. */
  shortUrl?: string;
  /** Calls the Pledges Edge Functions (admin keys) as this user. */
  api?: (path: string, init?: { method?: string; body?: unknown; otp?: string }) => Promise<unknown>;
}

/** An error whose message is meant for the person using the tool. */
export class ToolError extends Error {}

/** Reads a collection once (the DataStore is subscription based). */
export function list<K extends CollectionName>(ctx: Ctx, coll: K, eventId: string | null): Promise<CollectionMap[K][]> {
  if (ctx.store.list) return ctx.store.list(coll, eventId);
  return new Promise((resolve) => {
    let done = false;
    let unsub: (() => void) | undefined;
    unsub = ctx.store.subscribe(coll, eventId, (rows) => {
      if (done) return;
      done = true;
      resolve(rows);
      // The callback can run before subscribe returns.
      queueMicrotask(() => unsub?.());
    });
    if (done) unsub();
  });
}

export const isMember = (ctx: Ctx, ev: EventDoc) => ev.memberIds.includes(ctx.user.uid);

/** Loads an event the user may see: a committee member, or a super admin. */
export async function loadEvent(ctx: Ctx, eventId: string): Promise<EventDoc> {
  let ev: EventDoc | null = null;
  try {
    ev = await ctx.store.get('events', eventId);
  } catch {
    ev = null; // permission denied looks the same as missing, on purpose
  }
  if (!ev || !(isMember(ctx, ev) || ctx.user.superAdmin)) {
    throw new ToolError(`Event ${eventId} was not found, or you are not on its committee.`);
  }
  return ev;
}

/** Loads an event the user may change. Closed events are read-only except for super admins. */
export async function loadOpenEvent(ctx: Ctx, eventId: string): Promise<EventDoc> {
  const ev = await loadEvent(ctx, eventId);
  if (ev.status !== 'active' && !ctx.user.superAdmin) {
    throw new ToolError(`"${ev.name}" is closed, so it is read-only. A super admin can reopen it.`);
  }
  return ev;
}

/** Loads one document and checks it belongs to the given event. */
export async function loadInEvent<K extends Exclude<CollectionName, 'events'>>(
  ctx: Ctx, coll: K, id: string, eventId: string,
): Promise<CollectionMap[K]> {
  let d: CollectionMap[K] | null = null;
  try { d = await ctx.store.get(coll, id); } catch { d = null; }
  if (!d || (d as { eventId?: string }).eventId !== eventId) {
    throw new ToolError(`No ${coll.replace(/s$/, '')} ${id} in this event.`);
  }
  return d;
}

export function requireSuperAdmin(ctx: Ctx) {
  if (!ctx.user.superAdmin) throw new ToolError('Only platform super admins can do this.');
}

export async function audit(ctx: Ctx, eventId: string, action: string, target: string) {
  await ctx.store.create('audit', { eventId, actorId: ctx.user.uid, action: `mcp:${action}`, target });
}

export const formatDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

export const cardUrl = (ctx: Ctx, code: string) => `${ctx.appUrl.replace(/\/$/, '')}/c/${code}`;
/** Card link for a text message: the short domain when set, so SMS use fewer parts. */
export const cardTextUrl = (ctx: Ctx, code: string) => textCardLink(code, ctx.appUrl, ctx.shortUrl);

/** Drops undefined values so a patch only touches what it names. */
export function clean<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
