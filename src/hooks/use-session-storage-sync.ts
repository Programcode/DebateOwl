import { receiveSaved, withoutOlderDrafts } from '@/lib/stores/resilient-local-storage';
import { readVersions } from '@/lib/stores/row-versions';
import { useEffect } from 'react';
import { useSessionStore, type SessionState } from '@/lib/stores/session-store';

const SESSION_STORAGE_KEY = 'debate-trainer-storage';

interface PersistedSessionPayload {
  state?: Partial<SessionState>;
}

/** Another tab's snapshot, or null when it belongs to a different account. */
export function persistedSessionFromStorage(newValue: string, currentOwner: string | null): Partial<SessionState> | null {
  const payload = JSON.parse(newValue) as PersistedSessionPayload;
  if (!payload.state) return null;
  const incomingOwner = payload.state.ownerUserId ?? null;
  if (currentOwner && incomingOwner && incomingOwner !== currentOwner) return null;
  readVersions(payload);
  return payload.state;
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
