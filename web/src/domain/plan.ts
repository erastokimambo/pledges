// Event-readiness for the Reports page: days to go, each arrangement (venue, caterer…) with its money status,
// and the risks the committee should sort out, highest first. No UI in here.

import type { BudgetItemDoc, CardDoc, MeetingDoc, PledgeDoc } from './types';

export type Risk = 'high' | 'medium' | 'low';
export type ArrangementState = 'paid' | 'deposit' | 'unpaid' | 'overdue';

export interface Arrangement { item: BudgetItemDoc; balance: number; state: ArrangementState; daysToDue: number | null; risk: Risk | null }
/** `itemId`: the budget line to update; `category`: an arrangement still to add. */
export interface Issue { risk: Risk; key: string; vars?: Record<string, string | number>; link?: string; itemId?: string; category?: string }

/** The arrangements most weddings and sendoffs can't do without; missing ones become risks as the day nears. */
export const ESSENTIALS = ['venue', 'catering', 'decoration', 'sound', 'mc', 'photography'] as const;

const DAY = 86_400_000;
const midnight = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
/** Whole days from today to a YYYY-MM-DD date (negative when it has passed). */
export function daysUntil(isoDate: string, now = new Date()): number {
  return Math.round((midnight(new Date(`${isoDate}T12:00:00`)).getTime() - midnight(now).getTime()) / DAY);
}

export function planReport(input: {
  eventDate?: string; budget: BudgetItemDoc[]; pledges: PledgeDoc[]; paidByPledge: Map<string, number>;
  collected: number; spent: number; cards: CardDoc[]; meetings: MeetingDoc[]; toReview?: number;
}, now = new Date()) {
  const { eventDate, budget, pledges, paidByPledge, collected, spent, cards, meetings, toReview = 0 } = input;
  const daysLeft = eventDate ? daysUntil(eventDate, now) : null;
  const today = now.toISOString().slice(0, 10);

  // Each arrangement: paid / deposit / unpaid / overdue, and its own risk.
  const arrangements: Arrangement[] = budget.map((item) => {
    const balance = Math.max(0, item.agreedAmount - item.paidAmount);
    const daysToDue = item.balanceDueOn ? daysUntil(item.balanceDueOn, now) : null;
    let state: ArrangementState = balance === 0 ? 'paid' : item.paidAmount > 0 ? 'deposit' : 'unpaid';
    if (balance > 0 && daysToDue !== null && daysToDue < 0) state = 'overdue';
    let risk: Risk | null = null;
    if (balance > 0) {
      if (state === 'overdue' || (daysToDue !== null && daysToDue <= 14)) risk = 'high';
      else if (state === 'unpaid' && daysLeft !== null && daysLeft <= 60) risk = 'high';
      else if (daysToDue !== null && daysToDue <= 30) risk = 'medium';
      else if (state === 'unpaid') risk = 'low';
    }
    if (!risk && !item.vendorPhone && item.vendor) risk = 'low';
    return { item, balance, state, daysToDue, risk };
  }).sort((a, b) => rank(a.risk) - rank(b.risk) || (a.item.balanceDueOn ?? '9999').localeCompare(b.item.balanceDueOn ?? '9999'));

  const issues: Issue[] = [];
  const soon = daysLeft !== null && daysLeft >= 0;

  // 1. Vendor balances overdue or due within two weeks.
  for (const a of arrangements) {
    if (a.state === 'overdue') issues.push({ risk: 'high', key: 'overdueVendor', vars: { what: a.item.category, vendor: a.item.vendor ?? '', amount: a.balance, days: -(a.daysToDue ?? 0) }, link: 'budget', itemId: a.item.id });
    else if (a.balance > 0 && a.daysToDue !== null && a.daysToDue <= 14) issues.push({ risk: 'high', key: 'dueSoonVendor', vars: { what: a.item.category, vendor: a.item.vendor ?? '', amount: a.balance, days: a.daysToDue }, link: 'budget', itemId: a.item.id });
  }
  // 2. Essentials not booked yet.
  const booked = new Set(budget.map((b) => b.category));
  // A venue package can cover food (and decoration, sound): then no separate caterer is needed.
  const COVERS: Record<string, string> = { food: 'catering', decoration: 'decoration', sound: 'sound' };
  for (const b of budget) if (b.category === 'venue') for (const k of b.includes ?? []) if (COVERS[k]) booked.add(COVERS[k]);
  for (const c of ESSENTIALS) if (!booked.has(c)) {
    const risk: Risk = soon && daysLeft! <= 60 ? 'high' : soon && daysLeft! <= 120 ? 'medium' : 'low';
    issues.push({ risk, key: 'notBooked', vars: { what: c }, link: 'budget', category: c });
  }
  // 3. Money: can what's still owed to vendors be covered?
  const owedVendors = arrangements.reduce((s, a) => s + a.balance, 0);
  const cash = collected - spent;
  const toCome = pledges.reduce((s, p) => s + Math.max(0, p.amount - (paidByPledge.get(p.id) ?? 0)), 0);
  if (owedVendors > cash + toCome) issues.push({ risk: 'high', key: 'shortfall', vars: { amount: owedVendors - cash - toCome }, link: 'budget' });
  else if (owedVendors > cash) issues.push({ risk: soon && daysLeft! <= 30 ? 'high' : 'medium', key: 'needPledges', vars: { amount: owedVendors - cash }, link: 'pledges' });
  // 4. Pledges past their due date.
  const latePledges = pledges.filter((p) => p.dueOn && p.dueOn < today && (paidByPledge.get(p.id) ?? 0) < p.amount);
  // Money received but not yet matched to a pledge.
  if (toReview) issues.push({ risk: 'medium', key: 'toReview', vars: { n: toReview }, link: 'payments' });
  if (latePledges.length) issues.push({ risk: 'medium', key: 'latePledges', vars: { n: latePledges.length, amount: latePledges.reduce((s, p) => s + p.amount - (paidByPledge.get(p.id) ?? 0), 0) }, link: 'pledges' });
  // Catering: give the caterer the final number in time.
  for (const b of budget.filter((x) => (x.category === 'catering' || (x.category === 'venue' && !!x.includes?.includes('food'))) && x.headcountDueOn && !x.headcountConfirmed)) {
    const d = daysUntil(b.headcountDueOn!, now);
    if (d <= 7) issues.push({ risk: d <= 2 ? 'high' : 'medium', key: d < 0 ? 'headcountLate' : 'headcountDue', vars: { vendor: b.vendor ?? '', days: Math.abs(d) }, link: 'budget', itemId: b.id });
  }
  // 5. Vendors with no phone number on file.
  const noPhone = budget.filter((b) => b.vendor && !b.vendorPhone).length;
  if (noPhone) issues.push({ risk: 'low', key: 'noVendorPhone', vars: { n: noPhone }, link: 'budget' });
  // 6. Committee: overdue action items, and no meeting planned.
  const lateActions = meetings.filter((m) => m.status !== 'cancelled').flatMap((m) => m.actions ?? []).filter((a) => !a.done && a.text.trim() && a.due && a.due < today);
  if (lateActions.length) issues.push({ risk: 'medium', key: 'lateActions', vars: { n: lateActions.length }, link: 'meetings' });
  const nextMeeting = meetings.filter((m) => m.status === 'scheduled' && m.startsAt >= now.toISOString()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (soon && !nextMeeting) issues.push({ risk: daysLeft! <= 30 ? 'medium' : 'low', key: 'noMeeting', link: 'meetings' });
  // 7. Guests: cards not answered close to the day.
  const pending = cards.filter((c) => !c.rsvp || c.rsvp === 'pending').length;
  if (soon && daysLeft! <= 30 && pending) issues.push({ risk: daysLeft! <= 10 ? 'high' : 'medium', key: 'rsvpPending', vars: { n: pending }, link: 'cards' });
  if (soon && daysLeft! <= 45 && cards.length === 0) issues.push({ risk: 'high', key: 'noCards', link: 'cards' });

  issues.sort((a, b) => rank(a.risk) - rank(b.risk));

  // Committee progress: action items done, next and last meeting.
  const allActions = meetings.filter((m) => m.status !== 'cancelled').flatMap((m) => (m.actions ?? []).filter((a) => a.text.trim()));
  const lastHeld = meetings.filter((m) => m.status === 'held').sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0];
  const essentialsBooked = ESSENTIALS.filter((c) => booked.has(c)).length;

  return {
    daysLeft, arrangements, issues, owedVendors, cash, toCome,
    committee: { done: allActions.filter((a) => a.done).length, total: allActions.length, late: lateActions.length, nextMeeting, lastHeld, meetingsHeld: meetings.filter((m) => m.status === 'held').length },
    essentials: { booked: essentialsBooked, total: ESSENTIALS.length },
  };
}

const rank = (r: Risk | null) => (r === 'high' ? 0 : r === 'medium' ? 1 : r === 'low' ? 2 : 3);
