/**
 * Where cloud sync points, read from the build environment.
 *
 * Both values come from `.env.local` (or the host's environment settings) at
 * build time, never from the repository. With either one missing, sync is
 * switched off and the app works exactly as it always has: jobs live in this
 * browser and nowhere else.
 *
 * The anon key is the public half of a Supabase project — it is meant to ship
 * in the browser. What keeps one shop's jobs away from another's is the row
 * level security in supabase/migrations, not the secrecy of this key.
 */
export interface SyncConfig {
  url: string;
  anonKey: string;
}

export function syncConfig(): SyncConfig | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = env.VITE_SUPABASE_URL?.trim();
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url: url.replace(/\/+$/, ''), anonKey };
}
