import { supabase } from '@/lib/supabase/client';
import { SourceImportOutputSchema, type SourceImportOutput } from '@/lib/ai/schemas/source-import';

/** Why a page could not be imported, for the texts under `libraryPage.importError`. */
export type ImportFailure = 'tooSlow' | 'notText' | 'tooShort' | 'dailyLimit' | 'refused';

const FAILURES: Record<number, ImportFailure> = { 408: 'tooSlow', 415: 'notText', 422: 'tooShort', 429: 'dailyLimit', 502: 'refused', 504: 'tooSlow' };

export class SourceUrlImportError extends Error {
  constructor(readonly reason: ImportFailure) {
    super(`Source import failed: ${reason}`);
  }
}

export async function importSourceFromUrl(url: string): Promise<SourceImportOutput> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;

  const { data, error } = await supabase.functions.invoke('import-source', {
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    body: { url },
  });

  if (error) {
    const reason = FAILURES[(error as { context?: { status?: number } }).context?.status ?? 0];
    throw reason ? new SourceUrlImportError(reason) : error;
  }
  return SourceImportOutputSchema.parse(data);
}
