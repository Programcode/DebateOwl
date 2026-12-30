import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { supabase } from '@/lib/supabase/client';

/**
 * Postgres gives each version of a row its own number (`xmin`). A source or
 * result whose number is the one stored with it has not changed on any device, so
 * only the others are downloaded. A number belongs to the exact object read from the
 * server: an edit makes a new object, which has none and is loaded again.
 */
const versions = new WeakMap<object, string>();

/** The stored lists that are loaded this way. */
const LISTS = ['sourceLibrary', 'savedCases', 'savedAttacks', 'savedBrainstorms', 'savedFactoids', 'savedCrossfires'];
/** Raise when a stored item gets another shape: a changed row mapping or a new column. */
const FORMAT = 1;
/** More ids than this do not fit in an address, so the whole list is loaded. */
const MAX_IDS = 100;

type Listed = { id: string };
type Stored = { state?: object; rows?: { format: number; ids?: Record<string, string> } };
type Answer<T> = { data: T[] | null; error: { message?: string } | null; status: number };

const itemsIn = (state: object = {}) => LISTS.flatMap((list) => (state as Record<string, Listed[] | undefined>)[list] ?? []);

export function withVersion<T extends object>(item: T, version: string | undefined): T {
  if (version) versions.set(item, version);
  return item;
}

/** Takes in the numbers saved with a stored copy of the lists. */
export function readVersions({ state, rows }: Stored): void {
  if (rows?.format === FORMAT) for (const item of itemsIn(state)) withVersion(item, rows.ids?.[item.id]);
}

/** Saves the numbers beside the state: an older version of the app leaves them out, and everything loads in full. */
export function withRowVersions<S extends object>(storage: PersistStorage<S>): PersistStorage<S> {
  return {
    ...storage,
    getItem: (name) => {
      const stored = storage.getItem(name) as StorageValue<S> | null;
      if (stored) readVersions(stored);
      return stored;
    },
    setItem: (name, value) => storage.setItem(name, {
      ...value,
      // Read only when the store is really written out.
      get rows() {
        return { format: FORMAT, ids: Object.fromEntries(itemsIn(value.state).map((item) => [item.id, versions.get(item)])) };
      },
    } as StorageValue<S>),
  };
}

/** Whether `loadRows` gave back the item that was shown, and not a row. */
export const isUnchanged = <T extends Listed>(item: Listed | T): item is T => versions.has(item);

/** Every row of the table, newest first: as it is in `shown` when it has not changed, or else the row. */
export async function loadRows<Row extends Listed, T extends Listed>(table: string, shown: T[], all = '*'): Promise<Omit<Answer<Row | T>, 'status'>> {
  const read = async <R>(columns: string, ids?: string[]) => {
    const query = supabase.from(table).select(columns);
    return await (ids ? query.in('id', ids) : query.order('created_at', { ascending: false })) as unknown as Answer<R>;
  };
  const known = new Map<string, Row | T>(shown.filter(isUnchanged).map((item) => [item.id, item]));
  if (known.size > 0) {
    const { data: list } = await read<Listed & { xmin: string }>('id,xmin');
    const changed = list?.filter(({ id, xmin }) => !known.has(id) || versions.get(known.get(id)!) !== xmin).map(({ id }) => id);
    if (list && changed && changed.length <= MAX_IDS) {
      const { data, error } = changed.length > 0 ? await read<Row>(`${all},xmin`, changed) : { data: [] as Row[], error: null };
      for (const id of changed) known.delete(id);
      for (const row of data ?? []) known.set(row.id, row);
      // One deleted since the first answer has no row any more.
      return { data: data && list.flatMap(({ id }): Array<Row | T> => known.has(id) ? [known.get(id)!] : []), error };
    }
  }
  const full = await read<Row>(`${all},xmin`);
  // Without the numbers, if the database refuses to give them.
  return full.status === 400 || full.status === 403 ? await read<Row>(all) : full;
}
