import { createJSONStorage, type PersistStorage, type StateStorage, type StorageValue } from 'zustand/middleware';
import { shallow } from 'zustand/shallow';

/** Lists the server hydrates again. Drafts and the result on screen stay. */
const BULKY_LISTS = [
  'sourceLibrary',
  'sourceFolders',
  'savedCases',
  'savedAttacks',
  'savedBrainstorms',
  'savedFactoids',
  'savedChats',
  'savedFlowcharts',
  'savedCrossfires',
];

function isQuotaError(error: unknown): boolean {
  if (!(error instanceof DOMException)) return false;
  return error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || error.code === 22;
}

function readState(serialized: string): { envelope: { state?: Record<string, unknown> }; state: Record<string, unknown> } | null {
  try {
    const envelope = JSON.parse(serialized) as { state?: Record<string, unknown> };
    if (!envelope.state || typeof envelope.state !== 'object') return null;
    // A smaller copy lacks texts, so it must not say which rows it holds (row-versions.ts).
    delete (envelope as { rows?: unknown }).rows;
    return { envelope, state: envelope.state };
  } catch {
    return null;
  }
}

/** Drop source text first. Titles and ids stay, so the library does not flash empty. */
export function withoutSourceText(serialized: string): string | null {
  const parsed = readState(serialized);
  if (!parsed || !Array.isArray(parsed.state.sourceLibrary)) return null;
  parsed.state.sourceLibrary = parsed.state.sourceLibrary.map((item) => {
    if (!item || typeof item !== 'object') return item;
    return { ...(item as Record<string, unknown>), content: '' };
  });
  return JSON.stringify(parsed.envelope);
}

/** Last try: forget the bulky copies and keep the open draft. */
export function withoutBulkyLists(serialized: string): string | null {
  const parsed = readState(serialized);
  if (!parsed) return null;
  for (const key of BULKY_LISTS) delete parsed.state[key];
  return JSON.stringify(parsed.envelope);
}

/**
 * Zustand persist lets a full localStorage throw out of a tool page. On a quota
 * error, retry without source text, then without the bulky lists, then keep
 * going in memory.
 */
export function resilientSetItem(storage: Pick<Storage, 'setItem'>, key: string, value: string): void {
  const attempts = [value, withoutSourceText(value), withoutBulkyLists(value)]
    .filter((attempt): attempt is string => typeof attempt === 'string');
  const seen = new Set<string>();
  let lastQuota: unknown;
  for (const attempt of attempts) {
    if (seen.has(attempt)) continue;
    seen.add(attempt);
    try {
      storage.setItem(key, attempt);
      return;
    } catch (error) {
      if (!isQuotaError(error)) throw error;
      lastQuota = error;
    }
  }
  console.warn('[SessionStore] Local storage is full; this change stays in memory.', lastQuota);
}

const resilient = (area: () => Storage): StateStorage => ({
  getItem: (name) => area().getItem(name),
  setItem: (name, value) => {
    // Almost every save fits. Only one that does not needs the smaller copies.
    try {
      area().setItem(name, value);
    } catch {
      resilientSetItem(area(), name, value);
    }
  },
  removeItem: (name) => area().removeItem(name),
});

/** Where form text is saved between full saves of the store called `name`. */
const draftsKey = (name: string) => `${name}:drafts`;

let receiving = false;

/**
 * Take in what another tab saved. It is in storage already, so this tab does
 * not save it again: two tabs did that to each other without end, and each
 * save could put older text back over the last letters.
 */
export function receiveSaved(apply: () => void): void {
  receiving = true;
  try {
    apply();
  } finally {
    receiving = false;
  }
}

/** A full copy another tab saved, without form text this account has a newer small copy of. */
export function withoutOlderDrafts<S extends object>(name: string, full: S): Partial<S> {
  const newer = readState(localStorage.getItem(draftsKey(name)) ?? '')?.state;
  if (!newer || !('ownerUserId' in full) || newer.ownerUserId !== full.ownerUserId) return full;
  return Object.fromEntries(Object.entries(full).filter(([key]) => !(key in newer))) as Partial<S>;
}

/**
 * Zustand saves after every change to the store, also one to a field that is
 * never saved. A streamed answer changes such a field 30 times a second, and
 * each save wrote out the whole Library and every saved result, so a save with
 * nothing new in it is skipped.
 *
 * Form text changes on every letter, so a change to only the `drafts` fields is
 * saved under its own small key, at once. The next full save holds that text
 * too, and hiding or closing the page makes one, so the full copy is what any
 * other version of the app needs. Until then the small copy is the newer one.
 */
export function resilientLocalStorage<S extends object>(drafts: readonly string[], area = () => localStorage): PersistStorage<S> {
  const storage = createJSONStorage<S>(() => resilient(area))!;
  let saved: StorageValue<S> | null = null;
  /** The drafts copy this tab wrote or read last. Another tab's newer one is not ours to remove. */
  let draftsCopy: string | null = null;
  /** The store whose full copy is behind its drafts copy. */
  let behind: string | null = null;

  const field = (state: object, key: string) => (state as Record<string, unknown>)[key];

  const saveDrafts = (name: string, { state, version }: StorageValue<S>): boolean => {
    const copy = JSON.stringify({ state: Object.fromEntries(['ownerUserId', ...drafts].map((key) => [key, field(state, key)])), version });
    try {
      area().setItem(draftsKey(name), copy);
    } catch {
      // No room. The copy there is older than this text, so a full save that fits removes it.
      draftsCopy = area().getItem(draftsKey(name));
      return false;
    }
    draftsCopy = copy;
    behind = name;
    return true;
  };

  const saveAll = (name: string, value: StorageValue<S>): void => {
    const before = area().getItem(draftsKey(name)) === null ? null : area().getItem(name);
    void storage.setItem(name, value);
    behind = null;
    const copy = area().getItem(draftsKey(name));
    if (copy === null) return;
    if (readState(copy)?.state.ownerUserId === field(value.state, 'ownerUserId')) {
      if (copy !== draftsCopy) return;
      // Not even the smallest full copy fit, so the drafts copy stays, up to date.
      if (area().getItem(name) === before) {
        saveDrafts(name, value);
        return;
      }
    }
    area().removeItem(draftsKey(name));
    draftsCopy = null;
  };

  const flush = () => {
    // Only while the small copy is still this tab's. Without it another tab has saved something newer.
    if (behind && saved && area().getItem(draftsKey(behind)) === draftsCopy) saveAll(behind, saved);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush);
    // Phones often end a hidden page without another event.
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  }

  return {
    getItem: (name) => {
      const value = storage.getItem(name) as StorageValue<S> | null;
      const copy = area().getItem(draftsKey(name));
      const newer = copy === null ? null : readState(copy)?.state;
      // Kept to see what the first save changes.
      saved = value;
      if (!value || !newer || newer.ownerUserId !== field(value.state, 'ownerUserId')) return value;
      draftsCopy = copy;
      saved = { ...value, state: { ...value.state, ...Object.fromEntries(drafts.flatMap((key) => key in newer ? [[key, newer[key]]] : [])) } };
      return saved;
    },
    setItem: (name, value) => {
      const last = saved?.version === value.version ? saved.state : null;
      if (last && shallow(last, value.state)) return;
      saved = value;
      if (receiving) return;
      const changed = Object.keys(value.state).filter((key) => !last || !Object.is(field(last, key), field(value.state, key)));
      // Form text changed here is newer than any small copy, also one from another tab, so it replaces
      // that copy first. Without such a change the copy may hold another tab's last letters, and stays.
      const draftsSaved = changed.some((key) => drafts.includes(key)) && saveDrafts(name, value);
      // The small copy counts only next to a full one, which clearing all data removes.
      if (draftsSaved && name in area() && changed.every((key) => drafts.includes(key))) return;
      saveAll(name, value);
    },
    removeItem: (name) => {
      saved = null;
      draftsCopy = null;
      behind = null;
      area().removeItem(draftsKey(name));
      void storage.removeItem(name);
    },
  };
}
