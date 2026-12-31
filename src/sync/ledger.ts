import type { KeyValueStore } from '../store/jobLibrary';

/**
 * What this browser still owes the cloud, and how far it has read.
 *
 * Every save, copy and delete in the job library is noted here whether or not
 * anyone is signed in. That is what lets a browser work offline for a week
 * and still hand over the right changes when it next gets a connection — and
 * what stops a job deleted offline from coming back from the cloud.
 */

export const LEDGER_KEY = 'cabinetry.sync.v1';

export type PendingOp = {
  op: 'upsert' | 'delete';
  at: string;
  /** The cloud had no room for this job on the current plan. Not resent until something frees a place. */
  held?: boolean;
};

export interface SyncLedger {
  /** The newest server change already pulled, or null to pull everything. */
  cursor: string | null;
  /** Job id to the change not yet accepted by the server. */
  pending: Record<string, PendingOp>;
}

export const emptyLedger = (): SyncLedger => ({ cursor: null, pending: {} });

export function readLedger(store: KeyValueStore = localStorage): SyncLedger {
  try {
    const raw = store.getItem(LEDGER_KEY);
    if (!raw) return emptyLedger();
    const parsed = JSON.parse(raw) as Partial<SyncLedger>;
    return {
      cursor: typeof parsed.cursor === 'string' ? parsed.cursor : null,
      pending: parsed.pending && typeof parsed.pending === 'object' ? parsed.pending : {},
    };
  } catch {
    return emptyLedger();
  }
}

/**
 * Best effort. If the browser refuses even this small write, the library
 * itself is already saved; the worst case is one change syncing late.
 */
export function writeLedger(ledger: SyncLedger, store: KeyValueStore = localStorage): void {
  try {
    store.setItem(LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    /* see above */
  }
}

/** Note a library change for the next sync. The newest change to a job wins. */
export function markPending(
  id: string,
  op: PendingOp['op'],
  at: string = new Date().toISOString(),
  store: KeyValueStore = localStorage,
): void {
  const ledger = readLedger(store);
  ledger.pending[id] = { op, at };
  writeLedger(ledger, store);
}
