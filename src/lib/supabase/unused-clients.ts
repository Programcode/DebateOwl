/**
 * Stands in for @supabase/realtime-js and @supabase/storage-js (aliased in
 * vite.config.ts). supabase-js always builds both clients, and the app uses
 * neither: no live channels, no file storage. To use one, remove its alias.
 */
function unavailable(name: string): never {
  throw new Error(`Supabase ${name} is left out of this build. Remove its alias in vite.config.ts to use it.`);
}

export class RealtimeClient {
  /** supabase-js passes on every new access token. */
  async setAuth(): Promise<void> {}
  channel(): never { return unavailable('Realtime'); }
  getChannels(): never[] { return []; }
  async removeChannel(): Promise<'ok'> { return 'ok'; }
  async removeAllChannels(): Promise<never[]> { return []; }
}

export class StorageApiError extends Error {}

export class StorageClient {
  from(): never { return unavailable('Storage'); }
}
