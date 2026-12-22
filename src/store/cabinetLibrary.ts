import { create } from 'zustand';
import { normalizeLibraryCabinet, type LibraryCabinet } from '../domain/cabinetLibrary';
import type { KeyValueStore } from './jobLibrary';

/**
 * My cabinets as they sit in browser storage, and the store the screens read
 * them through.
 *
 * Like the client list, this browser's copy works with no account at all.
 * Signed in, it syncs to the cabinetry.cabinet_library table (see
 * src/sync/cabinetLibrary.ts). A delete leaves a record with no data behind,
 * so the delete reaches other devices the same way a save does.
 */

export const LIBRARY_KEY = 'cabinetry.myCabinets.v1';
export const LIBRARY_SYNC_KEY = 'cabinetry.myCabinets.sync.v1';

export interface LibraryRecord {
  /** When it was last saved or deleted here. Newest wins across devices. */
  savedAt: string;
  /** Null once deleted. */
  data: LibraryCabinet | null;
}

export type LibraryStore = Record<string, LibraryRecord>;

export interface LibraryLedger {
  /** synced_at of the newest row pulled so far. */
  cursor: string | null;
  /** Records the server has not seen yet, by id, with the savedAt to send. */
  pending: Record<string, string>;
}

const storage = (): KeyValueStore | null => (typeof localStorage === 'undefined' ? null : localStorage);

export function readLibrary(store: KeyValueStore | null = storage()): LibraryStore {
  if (!store) return {};
  try {
    const raw = JSON.parse(store.getItem(LIBRARY_KEY) ?? '{}') as LibraryStore;
    const out: LibraryStore = {};
    for (const [id, r] of Object.entries(raw ?? {})) {
      if (!r || typeof r.savedAt !== 'string') continue;
      out[id] = { savedAt: r.savedAt, data: r.data ? normalizeLibraryCabinet(r.data, id) : null };
    }
    return out;
  } catch {
    return {};
  }
}

export function writeLibrary(items: LibraryStore, store: KeyValueStore | null = storage()): string | null {
  if (!store) return 'Browser storage is not available.';
  try {
    store.setItem(LIBRARY_KEY, JSON.stringify(items));
    return null;
  } catch (e) {
    const err = e as Error;
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      return 'Browser storage is full, so the cabinet was not saved.';
    }
    return `Could not save My cabinets: ${err.message}`;
  }
}

export function readLibraryLedger(store: KeyValueStore | null = storage()): LibraryLedger {
  if (!store) return { cursor: null, pending: {} };
  try {
    const l = JSON.parse(store.getItem(LIBRARY_SYNC_KEY) ?? '{}') as Partial<LibraryLedger>;
    return { cursor: typeof l.cursor === 'string' ? l.cursor : null, pending: { ...(l.pending ?? {}) } };
  } catch {
    return { cursor: null, pending: {} };
  }
}

export function writeLibraryLedger(l: LibraryLedger, store: KeyValueStore | null = storage()): void {
  try {
    store?.setItem(LIBRARY_SYNC_KEY, JSON.stringify(l));
  } catch {
    /* the next sync pass simply sends more than it needs to */
  }
}

/** Saved cabinets still in the library, deleted ones left out, by name. */
export const liveLibrary = (items: LibraryStore): LibraryCabinet[] =>
  Object.values(items)
    .map((r) => r.data)
    .filter((c): c is LibraryCabinet => !!c)
    .sort((a, b) => a.name.localeCompare(b.name));

/**
 * Whether My cabinets have reached the account.
 * `local`: not synced (signed out, or sync is off for this copy).
 * `missing`: the server has no table for them yet.
 */
export type LibraryCloud = 'local' | 'synced' | 'missing';

let onLocalChange: (() => void) | null = null;
/** Called when the library changes here, so sync can push it. */
export function onLibrarySaved(fn: (() => void) | null) {
  onLocalChange = fn;
}

interface LibraryState {
  items: LibraryStore;
  cloud: LibraryCloud;
  reload: () => void;
  /** Save a new or changed cabinet; returns an error message when storage refused. */
  save: (item: LibraryCabinet) => string | null;
  rename: (id: string, name: string) => string | null;
  remove: (id: string) => string | null;
  setCloud: (c: LibraryCloud) => void;
}

function change(id: string, data: LibraryCabinet | null): { items: LibraryStore } | string {
  const items = readLibrary();
  const savedAt = new Date().toISOString();
  items[id] = { savedAt, data: data ? { ...data, updatedAt: savedAt } : null };
  const failed = writeLibrary(items);
  if (failed) return failed;
  const ledger = readLibraryLedger();
  ledger.pending[id] = savedAt;
  writeLibraryLedger(ledger);
  return { items };
}

export const useCabinetLibrary = create<LibraryState>((set) => ({
  items: readLibrary(),
  cloud: 'local',
  reload: () => set({ items: readLibrary() }),
  save: (item) => {
    const r = change(item.id, item);
    if (typeof r === 'string') return r;
    set(r);
    onLocalChange?.();
    return null;
  },
  rename: (id, name) => {
    const cur = readLibrary()[id]?.data;
    if (!cur) return 'That cabinet is no longer in My cabinets.';
    const r = change(id, { ...cur, name: name.trim() || cur.name });
    if (typeof r === 'string') return r;
    set(r);
    onLocalChange?.();
    return null;
  },
  remove: (id) => {
    const r = change(id, null);
    if (typeof r === 'string') return r;
    set(r);
    onLocalChange?.();
    return null;
  },
  setCloud: (cloud) => set({ cloud }),
}));

/** A saved cabinet by id, read straight from the store (for actions outside React). */
export const libraryCabinet = (id: string): LibraryCabinet | null => useCabinetLibrary.getState().items[id]?.data ?? null;
