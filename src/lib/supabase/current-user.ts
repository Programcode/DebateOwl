import { getActiveUserId, supabase } from './client';

/**
 * Who is signed in, without treating an Auth-server failure as signed out.
 *
 * `auth.getUser()` asks the server. When that call fails, the old stores saved
 * only in this browser and told the student the save worked. The id AuthProvider
 * already has, then the local session, still name the user so the write can go
 * to the database (or fail in the open).
 */
export async function currentUserId(): Promise<string | null> {
  const active = getActiveUserId();
  if (active) return active;

  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user?.id) return data.user.id;
  } catch {
    // The Auth server did not answer. Fall through to the local session.
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.user?.id ?? null;
}
