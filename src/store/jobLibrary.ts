import type { Project } from '../domain/types';

/**
 * The saved-job library as it sits in browser storage.
 *
 * Kept apart from the project store so cloud sync can read and write the same
 * library without pulling in the whole editor. Every function takes the
 * storage to use, defaulting to this browser's localStorage, so tests can run
 * two "browsers" side by side.
 */

export const LIST_KEY = 'cabinetry.projects.v1';

export type JobStore = Record<string, { savedAt: string; data: Project }>;

/** The subset of the Web Storage API the library uses. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readJobs(store: KeyValueStore = localStorage): JobStore {
  try {
    return JSON.parse(store.getItem(LIST_KEY) ?? '{}') as JobStore;
  } catch {
    return {};
  }
}

/**
 * Write the job library back to storage.
 *
 * Unlike the autosave of the open project, a failure here cannot be
 * swallowed. Saving a job is a deliberate act, and the whole library lives
 * under one key, so a shop with a few dozen jobs can genuinely run the browser
 * out of room. Told nothing, they would carry on believing the work is safely
 * filed away.
 */
export function writeJobs(jobs: JobStore, store: KeyValueStore = localStorage): string | null {
  try {
    store.setItem(LIST_KEY, JSON.stringify(jobs));
    return null;
  } catch (e) {
    const err = e as Error;
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      return 'Browser storage is full, so nothing was saved. Export a job to a file, then delete it from the library to free up room.';
    }
    return `Could not save the job library: ${err.message}`;
  }
}
