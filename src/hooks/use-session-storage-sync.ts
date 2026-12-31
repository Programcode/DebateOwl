import { receiveSaved, withoutOlderDrafts } from '@/lib/stores/resilient-local-storage';
import { readVersions } from '@/lib/stores/row-versions';
import { useEffect } from 'react';
import { SERVER_LISTS, useSessionStore, type SessionState } from '@/lib/stores/session-store';

const SESSION_STORAGE_KEY = 'debate-trainer-storage';

interface PersistedSessionPayload {
  state?: Partial<SessionState>;
}

/**
 * What another tab saved, or null when it belongs to a different account. Only
 * lists the server owns: the open result, Ask chat and drafts belong to each tab.
 */
function persistedSessionFromStorage(newValue: string, currentOwner: string | null): Partial<SessionState> | null {
  const payload = JSON.parse(newValue) as PersistedSessionPayload;
  if (!payload.state) return null;
  const incomingOwner = payload.state.ownerUserId ?? null;
  // Signed out counts as another account: neither tab takes the other's lists.
  if (!currentOwner || incomingOwner !== currentOwner) return null;
  readVersions(payload);
  return Object.fromEntries(SERVER_LISTS.flatMap((list) => payload.state![list] ? [[list, payload.state![list]]] : []));
}

export function useSessionStorageSync() {
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      // The store's own key, or the small one that holds form text between full saves.
      if (!event.key?.startsWith(SESSION_STORAGE_KEY) || !event.newValue) return;
      // Already replaced by a newer save, which has its own event.
      if (localStorage.getItem(event.key) !== event.newValue) return;

      try {
        const next = persistedSessionFromStorage(event.newValue, useSessionStore.getState().ownerUserId);
        if (next) receiveSaved(() => useSessionStore.setState(event.key === SESSION_STORAGE_KEY ? withoutOlderDrafts(SESSION_STORAGE_KEY, next) : next));
      } catch (error) {
        console.warn('[SessionStore] Failed to sync persisted state from another tab:', error);
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);
}
