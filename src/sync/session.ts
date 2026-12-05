import type { KeyValueStore } from '../store/jobLibrary';
import type { Session } from './supabase';

/** The signed-in session, kept so a reload does not sign you out. */
export const SESSION_KEY = 'cabinetry.auth.v1';

/** Refresh this long before the access token actually runs out. */
export const REFRESH_MARGIN_MS = 60_000;

export function loadSession(store: KeyValueStore = localStorage): Session | null {
  try {
    const raw = store.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s?.accessToken && s.refreshToken && s.user?.id ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session, store: KeyValueStore = localStorage): void {
  try {
    store.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* the session still works for this visit */
  }
}

export function clearSession(store: KeyValueStore = localStorage): void {
  try {
    store.removeItem(SESSION_KEY);
  } catch {
    /* nothing to do */
  }
}

export const needsRefresh = (s: Session, now = Date.now()) => s.expiresAt - REFRESH_MARGIN_MS <= now;
