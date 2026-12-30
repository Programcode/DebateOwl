import { captureProductEvent } from '@/lib/observability';
import type { ExportTool } from './document';

const TIMEOUT_MS = 30_000;

/** Google Drive access is missing or expired; the student has to grant it again. */
export class DriveAccessError extends Error {}

/** Saves a result to the student's Google Drive as a document and returns its address. */
export async function exportToGoogleDocs(mode: Exclude<ExportTool, 'sparring'>, data: object): Promise<string> {
  const { supabase, SUPABASE_URL } = await import('@/lib/supabase/client');
  const { data: { session } } = await supabase.auth.getSession();
  // Supabase only provides provider_token immediately after OAuth. The fallback
  // is scoped to this browser session so access tokens do not survive restarts.
  const accessToken = session?.provider_token ?? sessionStorage.getItem('google_provider_token');
  if (!session || !accessToken) throw new DriveAccessError();

  const response = await fetch(`${SUPABASE_URL}/functions/v1/export-gdoc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ mode, data, accessToken }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({})) as { code?: string; error?: string; documentUrl?: string };
  if (body.code === 'AUTH_EXPIRED' || body.code === 'DRIVE_SCOPE_REQUIRED' || response.status === 401 || response.status === 403) throw new DriveAccessError();
  if (!response.ok || !body.documentUrl) throw new Error(body.error ?? `Google Docs export failed (${response.status})`);
  captureProductEvent('content_exported', { format: 'google_docs', tool: mode });
  return body.documentUrl;
}
