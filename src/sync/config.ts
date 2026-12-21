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
  /**
   * Base address of the sign-in (Auth) API, without a trailing slash.
   * Normally the project's own `<url>/auth/v1`; set VITE_SUPABASE_AUTH_URL to
   * use a separate sign-in service that shares the same database, such as
   * Cabinetry's own one beside Cards on the Loose (its own sender, subject and
   * email). Data still goes to `<url>/rest/v1` either way.
   */
  authUrl?: string;
  /** True when authUrl is a separate service rather than the project's own. */
  separateAuth?: boolean;
}

export function syncConfig(): SyncConfig | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = env.VITE_SUPABASE_URL?.trim();
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  const base = url.replace(/\/+$/, '');
  const auth = env.VITE_SUPABASE_AUTH_URL?.trim().replace(/\/+$/, '');
  return { url: base, anonKey, authUrl: auth || `${base}/auth/v1`, separateAuth: !!auth };
}

/**
 * Cloudflare Turnstile site key for the sign-in form, or null.
 *
 * Needed only when the Supabase auth server has captcha protection switched
 * on: then every sign-in email request has to carry a Turnstile token, and
 * the server rejects it with "no captcha_token found" otherwise. The site key
 * is public (it ships in the page); the matching secret stays on the server.
 */
export function turnstileSiteKey(): string | null {
  const env = import.meta.env as Record<string, string | undefined>;
  return env.VITE_TURNSTILE_SITE_KEY?.trim() || null;
}

/**
 * Geoapify API key for the address search box, or null.
 *
 * Without it the search box is simply not shown and addresses are typed into
 * their fields by hand. The key ships in the page, so limit it to the site's
 * address in the Geoapify dashboard.
 */
export function geoapifyKey(): string | null {
  const env = import.meta.env as Record<string, string | undefined>;
  return env.VITE_GEOAPIFY_KEY?.trim() || null;
}
