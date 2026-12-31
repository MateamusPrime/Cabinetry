import { create } from 'zustand';
import { readJobs } from '../store/jobLibrary';
import { syncConfig } from './config';
import { syncOnce, type JobsApi } from './engine';
import { readLedger, writeLedger } from './ledger';
import { clearSession, loadSession, needsRefresh, saveSession } from './session';
import { onStandardsSaved, useShopStandards } from '../store/shopStandards';
import { syncStandards } from './standards';
import { onClientsSaved, useClients } from '../store/clients';
import { queueAllClients, syncClients } from './clients';
import { onLibrarySaved, useCabinetLibrary } from '../store/cabinetLibrary';
import { queueAllLibrary, syncLibrary } from './cabinetLibrary';
import { resetPlanForTests, restorePlan, usePlan } from '../plans/usePlan';
import { CONNECT_PATH } from '../connectRequest';
import { isAppPagePath, rememberSignInReturnPath, takeSignInReturnPath } from '../routePaths';
import { createSupabase, NetworkError, SupabaseError, type Session, type SupabaseApi } from './supabase';

/**
 * Cloud sync state and the actions behind the Jobs panel's sync section.
 *
 * With no backend configured the status is `off` and nothing here runs: no
 * requests, no timers, and the job library behaves exactly as it always has.
 */

export type SyncStatus = 'off' | 'signedOut' | 'idle' | 'syncing' | 'offline' | 'error';

interface SyncState {
  status: SyncStatus;
  email: string | null;
  lastSyncedAt: string | null;
  message: string | null;
  /** Address a sign-in email went to, while waiting for the code or link. */
  codeSentTo: string | null;
  /** Bumped when a pull changes the local library, so lists re-read it. */
  libraryVersion: number;

  /** Start sync for this page. Returns a cleanup for the listeners it adds. */
  init: (opts?: { fetch?: (input: string, init?: RequestInit) => Promise<Response> }) => () => void;
  /** `captchaToken`: the Turnstile token, when the sign-in form shows one. */
  sendLink: (email: string, captchaToken?: string) => Promise<string | null>;
  verifyCode: (code: string) => Promise<string | null>;
  cancelSignIn: () => void;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
  /** Ask again which plan this account is on, for example back from checkout. */
  refreshPlan: () => Promise<void>;
  /** A sign-in token good for a request to this site's own /api, or null. */
  accessToken: () => Promise<string | null>;
}

const OFFLINE_MESSAGE = 'Offline. Changes stay in this browser and sync when the connection is back.';
export const CAPTCHA_MISSING_MESSAGE =
  'The sync server asks for a captcha check before it sends sign-in emails, and this copy of the app ' +
  'has no Turnstile site key. Set VITE_TURNSTILE_SITE_KEY in the build and deploy again.';
const EXPIRED_MESSAGE = 'Your sign-in has expired. Sign in again to keep syncing.';
/** How often an open page checks for changes made elsewhere. */
export const POLL_MS = 120_000;
/** Quiet period after a library change before it is pushed. */
export const PUSH_DELAY_MS = 1500;

let api: SupabaseApi | null = null;
let session: Session | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let again = false;
/** The plan the held jobs were last tried on. */
let heldOnPlan: string | null = null;

type RemoteChangeListener = (ids: string[]) => void;
type SignInListener = () => void;
const remoteChangeListeners = new Set<RemoteChangeListener>();
// A save of the shop standards goes up like a job save does.
onStandardsSaved(() => requestSync());
// So does a change to the client list.
onClientsSaved(() => requestSync());
// And a change to My cabinets.
onLibrarySaved(() => requestSync());
const signInListeners = new Set<SignInListener>();

/** True when changes made now will reach the cloud. */
export const isSyncActive = () => !!api && !!session;

/** Called with the ids of library jobs a pull replaced or removed. */
export function onRemoteChange(fn: RemoteChangeListener): () => void {
  remoteChangeListeners.add(fn);
  return () => remoteChangeListeners.delete(fn);
}

/** Called once each time someone signs in on this page. */
export function onSignIn(fn: SignInListener): () => void {
  signInListeners.add(fn);
  return () => signInListeners.delete(fn);
}

/** Ask for a sync soon. Cheap to call often; calls inside the delay collapse. */
export function requestSync(delay = PUSH_DELAY_MS): void {
  if (!isSyncActive()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void useSync.getState().syncNow();
  }, delay);
}

/** Forget the session and server. Tests only. */
export function resetSyncForTests(): void {
  if (timer) clearTimeout(timer);
  api = null;
  session = null;
  timer = null;
  inFlight = null;
  again = false;
  heldOnPlan = null;
  resetPlanForTests();
  useShopStandards.getState().setCloud('local');
  useClients.getState().setCloud('local');
  useCabinetLibrary.getState().setCloud('local');
  // Listeners stay: the project store registers them once, at import.
  useSync.setState({
    status: 'off',
    email: null,
    lastSyncedAt: null,
    message: null,
    codeSentTo: null,
    libraryVersion: 0,
  });
}

/** Link types a sign-in email can carry; anything else is not ours to verify. */
const TOKEN_HASH_TYPES = new Set(['email', 'magiclink', 'signup']);

/** Where a sign-in link should land: this page, with no trailing slash. */
export const CONFIRM_PATH = '/auth/confirm';

export function signInReturnAddress(loc: Pick<Location, 'origin' | 'pathname'> = location): string {
  // A page of the app (/cut-list, /settings/…) asks for the site itself, the
  // address the server already allows; the page is remembered on this device
  // and the link goes back to it (rememberSignInReturnPath). The Connect page
  // can't be come back to; it waits for the sign-in instead.
  const path =
    loc.pathname === CONFIRM_PATH || loc.pathname === CONNECT_PATH || isAppPagePath(loc.pathname) ? '' : loc.pathname.replace(/\/+$/, '');
  return loc.origin + path;
}

/**
 * A `?token_hash=…&type=…` sign-in link in the address, if there is one.
 * Taken out of the address straight away, like the tokens in a fragment.
 */
function takeTokenHashFromAddress(): { tokenHash: string; type: string } | null {
  if (typeof location === 'undefined') return null;
  const params = new URLSearchParams(location.search);
  const tokenHash = params.get('token_hash');
  if (!tokenHash) return null;
  const type = params.get('type') || 'email';
  for (const k of ['token_hash', 'type', 'next', 'redirect_to']) params.delete(k);
  const rest = params.toString();
  // The emailed link always opens /auth/confirm; go back to the page the
  // email was asked from.
  const path = location.pathname === CONFIRM_PATH ? takeSignInReturnPath() : location.pathname;
  history.replaceState(null, '', path + (rest ? `?${rest}` : '') + location.hash);
  return { tokenHash, type };
}

const errorText = (e: unknown) =>
  e instanceof NetworkError
    ? 'Could not reach the sync server. Check the connection and try again.'
    : (e as Error).message || 'Something went wrong.';

export const useSync = create<SyncState>((set, get) => {
  const endSession = (message: string | null) => {
    session = null;
    clearSession();
    if (timer) clearTimeout(timer);
    timer = null;
    useShopStandards.getState().setCloud('local');
    useClients.getState().setCloud('local');
    useCabinetLibrary.getState().setCloud('local');
    heldOnPlan = null;
    usePlan.getState().setAccount(null);
    set({ status: 'signedOut', email: null, message });
  };

  const startSession = (s: Session) => {
    session = s;
    saveSession(s);
    // Everything already in this browser's library goes up with the first
    // sync, and the whole cloud library comes down. Newest save wins.
    const ledger = readLedger();
    for (const [id, entry] of Object.entries(readJobs())) {
      if (!ledger.pending[id]) ledger.pending[id] = { op: 'upsert', at: entry.savedAt };
    }
    ledger.cursor = null;
    writeLedger(ledger);
    queueAllClients();
    queueAllLibrary();
    set({ status: 'idle', email: s.user.email, message: null, codeSentTo: null });
    for (const fn of signInListeners) fn();
    void get().syncNow();
  };

  /** A session whose access token is good for at least another minute. */
  const fresh = async (force = false): Promise<Session | null> => {
    if (!api || !session) return null;
    if (!force && !needsRefresh(session)) return session;
    try {
      session = await api.refresh(session.refreshToken);
      saveSession(session);
      return session;
    } catch (e) {
      if (e instanceof SupabaseError && (e.status === 400 || e.status === 401)) {
        endSession(EXPIRED_MESSAGE);
        return null;
      }
      throw e;
    }
  };

  /** Run a request, refreshing the token once if the server rejects it. */
  const authed = async <T>(fn: (token: string) => Promise<T>): Promise<T> => {
    const s = await fresh();
    if (!s) throw new SupabaseError(EXPIRED_MESSAGE, 401);
    try {
      return await fn(s.accessToken);
    } catch (e) {
      if (!(e instanceof SupabaseError) || e.status !== 401) throw e;
      const r = await fresh(true);
      if (!r) throw new SupabaseError(EXPIRED_MESSAGE, 401);
      return fn(r.accessToken);
    }
  };

  /** Shop standards ride along with each sync; trouble there never stops job sync. */
  const runStandards = async (a: SupabaseApi, userId: string) => {
    const standards = useShopStandards.getState();
    try {
      const r = await syncStandards(
        {
          pull: () => authed((t) => a.pullStandards(t)),
          push: (row) => authed((t) => a.pushStandards(t, row)),
        },
        userId,
      );
      if (r === 'pulled') standards.reload();
      standards.setCloud(r === 'missing' ? 'missing' : 'synced');
    } catch (e) {
      if (e instanceof NetworkError) throw e;
      standards.setCloud('local');
    }
  };

  /** The client list rides along too; trouble there never stops job sync. */
  const runClients = async (a: SupabaseApi, userId: string) => {
    const clients = useClients.getState();
    try {
      const r = await syncClients(
        {
          pull: (since) => authed((t) => a.pullClients(t, since)),
          push: (rows) => authed((t) => a.pushClients(t, rows)),
        },
        userId,
      );
      if (r.status === 'done' && r.changed) clients.reload();
      clients.setCloud(r.status === 'missing' ? 'missing' : 'synced');
    } catch (e) {
      if (e instanceof NetworkError) throw e;
      clients.setCloud('local');
    }
  };

  /** My cabinets ride along too; trouble there never stops job sync. */
  const runLibrary = async (a: SupabaseApi, userId: string) => {
    const lib = useCabinetLibrary.getState();
    try {
      const r = await syncLibrary(
        {
          pull: (since) => authed((t) => a.pullLibrary(t, since)),
          push: (rows) => authed((t) => a.pushLibrary(t, rows)),
        },
        userId,
      );
      if (r.status === 'done' && r.changed) lib.reload();
      lib.setCloud(r.status === 'missing' ? 'missing' : 'synced');
    } catch (e) {
      if (e instanceof NetworkError) throw e;
      lib.setCloud('local');
    }
  };

  /** Which plan the account is on. Trouble there never stops job sync. */
  const runPlan = async (a: SupabaseApi) => {
    try {
      usePlan.getState().setAccount(await authed((t) => a.myPlan(t)));
    } catch (e) {
      if (e instanceof NetworkError) throw e;
      // A server from before plans has no such function: nothing is limited.
      if (e instanceof SupabaseError && e.status === 404) {
        usePlan.getState().setAccount({ plan: 'free', starts_at: null, given_until: null, paid: null });
      }
    }
  };

  const runSync = async () => {
    if (!api || !session) return;
    set({ status: 'syncing' });
    const a = api;
    const jobsApi: JobsApi = {
      pull: (since) => authed((t) => a.pullJobs(t, since)),
      push: (rows) => authed((t) => a.pushJobs(t, rows)),
    };
    try {
      const userId = session.user.id;
      await runPlan(a);
      if (!session) return;
      const { plan, startsAt } = usePlan.getState();
      const planNow = `${plan}|${startsAt}`;
      const result = await syncOnce(jobsApi, userId, undefined, { retryHeld: heldOnPlan !== planNow });
      if (!session) return; // signed out mid-pass
      heldOnPlan = planNow;
      usePlan.getState().setHeldJobs(result.held ?? 0);
      if (result.changed.length > 0) {
        set((st) => ({ libraryVersion: st.libraryVersion + 1 }));
        for (const fn of remoteChangeListeners) fn(result.changed);
      }
      await runStandards(a, userId);
      if (!session) return;
      await runClients(a, userId);
      if (!session) return;
      await runLibrary(a, userId);
      if (!session) return;
      set({ status: 'idle', lastSyncedAt: new Date().toISOString(), message: null });
    } catch (e) {
      if (!session) return; // endSession already explained it
      if (e instanceof NetworkError) set({ status: 'offline', message: OFFLINE_MESSAGE });
      else set({ status: 'error', message: errorText(e) });
    }
  };

  return {
    status: 'off',
    email: null,
    lastSyncedAt: null,
    message: null,
    codeSentTo: null,
    libraryVersion: 0,

    init: (opts) => {
      const cfg = syncConfig();
      if (!cfg) {
        set({ status: 'off' });
        return () => {};
      }
      api = createSupabase(cfg, opts?.fetch);
      restorePlan();
      session = loadSession();

      // Opened from the emailed link: the tokens ride in the address. Take
      // them out of the address bar straight away so they are not left
      // sitting in history or copied along with a link.
      const hash = typeof location !== 'undefined' ? location.hash : '';
      const fromLink = takeTokenHashFromAddress();
      if (fromLink) {
        set({ status: session ? 'idle' : 'signedOut' });
        if (!TOKEN_HASH_TYPES.has(fromLink.type)) {
          set({ message: 'That link is not a sign-in link for this app.' });
        } else {
          api
            .verifyTokenHash(fromLink.tokenHash, fromLink.type)
            .then((s) => startSession(s))
            .catch((e) =>
              set({ status: session ? 'idle' : 'signedOut', message: `Sign-in failed: ${errorText(e)}` }),
            );
        }
      } else if (/access_token=|error_description=/.test(hash)) {
        history.replaceState(null, '', location.pathname + location.search);
        set({ status: session ? 'idle' : 'signedOut' });
        api
          .sessionFromRedirect(hash)
          .then((s) => {
            if (s) startSession(s);
          })
          .catch((e) => set({ status: 'signedOut', message: `Sign-in failed: ${errorText(e)}` }));
      } else if (session) {
        set({ status: 'idle', email: session.user.email, message: null });
        void get().syncNow();
      } else {
        set({ status: 'signedOut' });
      }

      const now = () => requestSync(0);
      const onVisible = () => {
        if (document.visibilityState === 'visible') now();
      };
      window.addEventListener('online', now);
      document.addEventListener('visibilitychange', onVisible);
      const poll = setInterval(now, POLL_MS);
      return () => {
        window.removeEventListener('online', now);
        document.removeEventListener('visibilitychange', onVisible);
        clearInterval(poll);
      };
    },

    sendLink: async (email, captchaToken) => {
      if (!api) return 'Cloud sync is not set up for this copy of the app.';
      const addr = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) return 'Enter a full email address.';
      try {
        if (typeof location !== 'undefined') rememberSignInReturnPath(location.pathname);
        await api.sendSignInEmail(addr, signInReturnAddress(), captchaToken);
        set({ codeSentTo: addr, message: null });
        return null;
      } catch (e) {
        if (!captchaToken && e instanceof SupabaseError && /captcha/i.test(e.message)) return CAPTCHA_MISSING_MESSAGE;
        return errorText(e);
      }
    },

    verifyCode: async (code) => {
      const to = get().codeSentTo;
      if (!api || !to) return 'Ask for a sign-in email first.';
      const token = code.replace(/\s+/g, '');
      if (!token) return 'Enter the code from the email.';
      try {
        startSession(await api.verifyEmailCode(to, token));
        return null;
      } catch (e) {
        return errorText(e);
      }
    },

    cancelSignIn: () => set({ codeSentTo: null }),

    signOut: async () => {
      const s = session;
      endSession(null);
      if (api && s) {
        try {
          await api.signOut(s.accessToken);
        } catch {
          /* signed out here either way */
        }
      }
    },

    refreshPlan: async () => {
      if (!api || !session) return;
      try {
        await runPlan(api);
      } catch {
        /* offline: the plan on screen stands */
      }
    },

    accessToken: async () => {
      try {
        return (await fresh())?.accessToken ?? null;
      } catch {
        return null;
      }
    },

    syncNow: async () => {
      if (!api) return;
      if (!session) {
        set({ status: 'signedOut' });
        return;
      }
      if (inFlight) {
        again = true;
        return inFlight;
      }
      inFlight = runSync().finally(() => {
        inFlight = null;
        if (again) {
          again = false;
          requestSync(0);
        }
      });
      return inFlight;
    },
  };
});
