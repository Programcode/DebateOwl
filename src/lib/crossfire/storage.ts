import * as core from '@debatelab/core/crossfire/storage';
import type { CrossfireState } from '@debatelab/core/crossfire/schemas';

export { CROSSFIRE_STORAGE_KEY_PREFIX, MAX_CROSSFIRE_STORAGE_CHARS, crossfireStorageKey } from '@debatelab/core/crossfire/storage';

// The shared module takes storage explicitly; the web always uses localStorage.
export const loadCrossfireDraft = (ownerId: string) => core.loadCrossfireDraft(ownerId, window.localStorage);
export const saveCrossfireDraft = (ownerId: string, state: CrossfireState) => core.saveCrossfireDraft(ownerId, state, window.localStorage);
export const clearCrossfireDraft = (ownerId: string) => core.clearCrossfireDraft(ownerId, window.localStorage);
export const clearCrossfireDraftOnAuthChange = (previousUserId: string | undefined, nextUserId: string | undefined) =>
  core.clearCrossfireDraftOnAuthChange(previousUserId, nextUserId, window.localStorage);
