import { useEffect, useState } from 'react';
import type { CollectionMap, CollectionName, ID } from '../domain/types';
import { store } from './index';

/**
 * Live rows of one collection for one event (`null` = all the person can see, `undefined` = none).
 * Rows are tied to the event they were loaded for, so leaving an event (or switching to another)
 * never shows the previous event's rows.
 */
const EMPTY: never[] = [];

export function useCollection<K extends CollectionName>(coll: K, eventId: ID | null | undefined) {
  const key = eventId === undefined ? undefined : `${coll}:${eventId ?? '*'}`;
  const [state, setState] = useState<{ key?: string; rows: CollectionMap[K][] }>({ rows: [] });
  useEffect(() => {
    if (eventId === undefined) return;
    const k = `${coll}:${eventId ?? '*'}`;
    return store.subscribe(coll, eventId, (r) => setState({ key: k, rows: r }));
  }, [coll, eventId]);
  const current = key !== undefined && state.key === key;
  return { rows: current ? state.rows : (EMPTY as CollectionMap[K][]), loading: key !== undefined && !current };
}
