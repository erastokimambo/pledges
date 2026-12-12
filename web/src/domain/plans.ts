// What each plan allows. The database enforces the same limits (supabase/migrations/*_plans.sql,
// private.default_limits); the app uses these to show usage and upgrade prompts before a refusal.
import type { PlanId } from './types';

export interface PlanLimits {
  /** Contacts (contributors). null = unlimited. */
  contributors: number | null;
  /** Committee members, not counting the owner. null = unlimited. */
  committee: number | null;
  /** Committee members who are managers (can do what the owner does). null = unlimited. */
  managers: number | null;
  /** SMS included with the plan. */
  sms: number;
  /** Invitation cards with QR and RSVP. */
  cards: boolean;
  /** Reading payments from pasted mobile-money SMS. */
  smsMatching: boolean;
  /** CSV export from Reports. */
  export: boolean;
}

export const PLAN_IDS: PlanId[] = ['free', 'event', 'plus'];

/** Keep in step with private.default_limits() in the plans migration. */
export const DEFAULT_LIMITS: Record<PlanId, PlanLimits> = {
  free: { contributors: 50, committee: 2, managers: 1, sms: 20, cards: false, smsMatching: false, export: false },
  event: { contributors: 300, committee: 10, managers: 5, sms: 200, cards: true, smsMatching: true, export: true },
  plus: { contributors: null, committee: null, managers: null, sms: 600, cards: true, smsMatching: true, export: true },
};

export type Feature = 'cards' | 'smsMatching' | 'export';
export type Gate = 'contributors' | 'committee' | 'managers' | Feature;

export const planOf = (e?: { plan?: PlanId } | null): PlanId => e?.plan ?? 'free';

export const planRank = (p: PlanId) => PLAN_IDS.indexOf(p);

/** Limits for a plan: the defaults with whatever super admins saved on top. */
export function limitsFor(plan: PlanId, saved?: Partial<PlanLimits> | null): PlanLimits {
  return { ...DEFAULT_LIMITS[plan], ...(saved ?? {}) };
}

/** How many more fit under a limit (Infinity when unlimited). */
export function roomLeft(limit: number | null, used: number): number {
  return limit == null ? Infinity : Math.max(0, limit - used);
}

/** The cheapest plan above `from` that lifts this gate, or null when none does. */
export function planThatAllows(gate: Gate, from: PlanId, limits: (p: PlanId) => PlanLimits, need = 1, used = 0): PlanId | null {
  for (const p of PLAN_IDS) {
    if (planRank(p) <= planRank(from)) continue;
    const l = limits(p);
    if (gate === 'contributors' || gate === 'committee' || gate === 'managers') {
      if (roomLeft(l[gate], used) >= need) return p;
    } else if (l[gate]) return p;
  }
  return null;
}

/** What an upgrade costs: the difference between the plans' prices (never negative). */
export function upgradeCost(from: number, to: number): number {
  return Math.max(0, to - from);
}

/** The gate named by a database refusal ("plan_limit:contributors"), or null for other errors. */
export function planLimitError(e: unknown): Gate | null {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  const m = /plan_limit:(contributors|committee|managers|cards|smsMatching|export)/.exec(msg);
  return m ? (m[1] as Gate) : null;
}

/** Mobile-money transaction references are letters and digits, at least 6 long. */
export function cleanReference(ref: string): string {
  return ref.trim().toUpperCase();
}
export const validReference = (ref: string) => /^[A-Z0-9.\-]{6,}$/.test(cleanReference(ref));
