import { useEffect, useState } from 'react';
import type { CollectionMap, CollectionName, ID } from '../domain/types';
import { store } from './index';

export function useCollection<K extends CollectionName>(coll: K, eventId: ID | null | undefined) {
  const [rows, setRows] = useState<CollectionMap[K][]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (eventId === undefined) return;
    setLoading(true);
    return store.subscribe(coll, eventId, (r) => {
      setRows(r);
      setLoading(false);
    });
  }, [coll, eventId]);
  return { rows, loading };
}
