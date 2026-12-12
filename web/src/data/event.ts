import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useCollection } from './hooks';
import { store } from './index';
import { paidByPledge, eventTotals } from '../domain/money';

export function useEventId(): string {
  const { eventId } = useParams();
  return eventId!;
}

/** Everything a page needs about one event, kept live. */
export function useEventData() {
  const eventId = useEventId();
  const event = useCollection('events', eventId).rows[0];
  const contacts = useCollection('contacts', eventId).rows;
  const pledges = useCollection('pledges', eventId).rows;
  const payments = useCollection('payments', eventId).rows;
  const budget = useCollection('budgetItems', eventId).rows;
  const cards = useCollection('cards', eventId).rows;
  const contactById = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);
  const paid = useMemo(() => paidByPledge(payments), [payments]);
  const moneyIn = useCollection('moneyIn', eventId).rows;
  const totals = useMemo(() => eventTotals(pledges, payments, budget, moneyIn), [pledges, payments, budget, moneyIn]);
  return { eventId, event, contacts, pledges, payments, budget, cards, moneyIn, contactById, paid, totals };
}

export async function audit(eventId: string, actorId: string, action: string, target: string) {
  await store.create('audit', { eventId, actorId, action, target });
}
