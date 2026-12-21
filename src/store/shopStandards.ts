import { create } from 'zustand';
import type { ShopStandards } from '../domain/shopStandards';
import type { KeyValueStore } from './jobLibrary';

/**
 * The saved shop standards, kept in this browser and synced to the account.
 *
 * Clearing leaves a record with no data behind, so the clear reaches other
 * devices the same way a save does: the newest record wins.
 */

export const STANDARDS_KEY = 'cabinetry.shopStandards.v1';

export interface StandardsRecord {
  /** When the standards were saved or cleared. Newest wins across devices. */
  savedAt: string;
  /** Null once cleared. */
  data: ShopStandards | null;
}

const storage = (): KeyValueStore | null => (typeof localStorage === 'undefined' ? null : localStorage);

export function readStandards(store: KeyValueStore | null = storage()): StandardsRecord | null {
  if (!store) return null;
  try {
    const raw = store.getItem(STANDARDS_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as StandardsRecord;
    return r && typeof r.savedAt === 'string' ? { savedAt: r.savedAt, data: r.data ?? null } : null;
  } catch {
    return null;
  }
}

export function writeStandards(r: StandardsRecord, store: KeyValueStore | null = storage()): string | null {
  if (!store) return 'Browser storage is not available.';
  try {
    store.setItem(STANDARDS_KEY, JSON.stringify(r));
    return null;
  } catch (e) {
    return `Could not save your shop standards: ${(e as Error).message}`;
  }
}

/**
 * Whether the saved standards have reached the account.
 * `local`: never synced (signed out, or sync is off for this copy).
 * `missing`: the server has no table for them yet.
 */
export type StandardsCloud = 'local' | 'synced' | 'missing';

interface StandardsState {
  record: StandardsRecord | null;
  cloud: StandardsCloud;
  /** Re-read from storage, after a sync brought in a newer copy. */
  reload: () => void;
  /** Save or clear; returns an error message when storage refused. */
  set: (data: ShopStandards | null) => string | null;
  setCloud: (c: StandardsCloud) => void;
}

/** The current standards, or null when none are saved. */
export const currentStandards = (): ShopStandards | null => useShopStandards.getState().record?.data ?? null;

/** Called when the standards change here, so sync can push them. */
let onLocalChange: (() => void) | null = null;
export function onStandardsSaved(fn: (() => void) | null) {
  onLocalChange = fn;
}

export const useShopStandards = create<StandardsState>((set) => ({
  record: readStandards(),
  cloud: 'local',
  reload: () => set({ record: readStandards() }),
  set: (data) => {
    const record: StandardsRecord = { savedAt: new Date().toISOString(), data };
    const failed = writeStandards(record);
    if (failed) return failed;
    set({ record, cloud: 'local' });
    onLocalChange?.();
    return null;
  },
  setCloud: (cloud) => set({ cloud }),
}));
