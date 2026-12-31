import type { Project } from '../domain/types';
import { readJobs, writeJobs, type JobStore, type KeyValueStore } from '../store/jobLibrary';
import { readLedger, writeLedger, type SyncLedger } from './ledger';

/**
 * Two-way sync of the job library, newest save wins.
 *
 * The browser's own library stays the working copy: the app reads and writes
 * it exactly as it did before sync existed, online or not. A sync pass pulls
 * whatever changed on the server since the last pass, folds it into the local
 * library, then pushes the local changes the server has not seen yet.
 *
 * Conflicts are settled per job by the time it was saved. The server applies
 * the same rule (see supabase/migrations), so two devices pushing at once
 * cannot let an older copy land on top of a newer one.
 */

/** One row of the cabinetry.jobs table as the API returns it. */
export interface RemoteJob {
  id: string;
  name: string;
  client: string;
  data: Project | null;
  updated_at: string;
  deleted: boolean;
  synced_at: string;
}

/** One row as this browser sends it. */
export interface OutgoingJob {
  user_id: string;
  id: string;
  name: string;
  client: string;
  data: Project | null;
  updated_at: string;
  deleted: boolean;
}

/** The two calls a sync pass makes against the server. */
export interface JobsApi {
  /** Rows changed after `since`, or every row when `since` is null. */
  pull(since: string | null): Promise<RemoteJob[]>;
  /**
   * Resolves with the ids the server kept, or nothing when it kept them all.
   * A job over the plan's limit is left out (supabase/migrations, plans).
   */
  push(rows: OutgoingJob[]): Promise<string[] | void>;
}

export interface SyncResult {
  /** Jobs whose local copy changed because of the pull. */
  changed: string[];
  /** Local changes the server accepted. */
  pushed: number;
  /** Jobs only in this browser because the plan's cloud library is full. */
  held?: number;
}

/**
 * Re-read a little behind the cursor. Rows committed out of order can carry a
 * change time just before one already seen; reading them twice is harmless,
 * missing one is not.
 */
export const PULL_OVERLAP_MS = 60_000;

/** Rows per push request, so one huge library does not make one huge request. */
export const PUSH_BATCH = 20;

const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

const isProject = (v: unknown): v is Project =>
  !!v && typeof v === 'object' && Array.isArray((v as Project).cabinets);

/**
 * Fold pulled rows into the local library. Pure: returns new copies and the
 * ids whose local copy changed, so the caller can refresh what is on screen.
 */
export function mergeRemote(
  jobs: JobStore,
  ledger: SyncLedger,
  rows: RemoteJob[],
): { jobs: JobStore; ledger: SyncLedger; changed: string[] } {
  const nextJobs: JobStore = { ...jobs };
  const next: SyncLedger = { cursor: ledger.cursor, pending: { ...ledger.pending } };
  const changed: string[] = [];

  for (const row of rows) {
    if (!next.cursor || time(row.synced_at) > time(next.cursor)) next.cursor = row.synced_at;

    const local = nextJobs[row.id];
    const pend = next.pending[row.id];
    const remoteAt = time(row.updated_at);

    if (row.deleted) {
      if (local) {
        // An edit made here after the delete elsewhere keeps the job alive.
        if (pend?.op === 'upsert' && time(local.savedAt) > remoteAt) continue;
        delete nextJobs[row.id];
        delete next.pending[row.id];
        changed.push(row.id);
      } else if (pend?.op === 'delete' && time(pend.at) <= remoteAt) {
        delete next.pending[row.id];
      }
      continue;
    }

    if (!isProject(row.data)) continue;

    if (local) {
      const localAt = time(local.savedAt);
      if (remoteAt > localAt) {
        nextJobs[row.id] = { savedAt: new Date(remoteAt).toISOString(), data: row.data };
        delete next.pending[row.id];
        changed.push(row.id);
      } else if (remoteAt === localAt) {
        if (pend?.op === 'upsert') delete next.pending[row.id];
      } else if (!pend) {
        // Ours is newer and nothing is queued — queue it so the server catches up.
        next.pending[row.id] = { op: 'upsert', at: local.savedAt };
      }
      continue;
    }

    // Deleted here after the server's copy was saved: the delete stands.
    if (pend?.op === 'delete' && time(pend.at) >= remoteAt) continue;
    nextJobs[row.id] = { savedAt: new Date(remoteAt).toISOString(), data: row.data };
    delete next.pending[row.id];
    changed.push(row.id);
  }

  return { jobs: nextJobs, ledger: next, changed };
}

/** The rows to send for everything still pending. */
export function outgoingRows(jobs: JobStore, ledger: SyncLedger, userId: string): OutgoingJob[] {
  const rows: OutgoingJob[] = [];
  for (const [id, pend] of Object.entries(ledger.pending)) {
    if (pend.op === 'delete') {
      rows.push({ user_id: userId, id, name: '', client: '', data: null, updated_at: pend.at, deleted: true });
      continue;
    }
    const local = jobs[id];
    if (!local) continue;
    rows.push({
      user_id: userId,
      id,
      name: local.data.name ?? '',
      client: local.data.client ?? '',
      data: local.data,
      updated_at: local.savedAt,
      deleted: false,
    });
  }
  return rows;
}

/** Where the next pull starts, allowing for the overlap. */
export function pullFrom(cursor: string | null): string | null {
  if (!cursor) return null;
  const t = time(cursor);
  return t ? new Date(t - PULL_OVERLAP_MS).toISOString() : null;
}

/**
 * One full sync pass: pull, merge, push.
 *
 * Throws on network or server errors, leaving the local library and the
 * pending list exactly as consistent as before — a failed pass is simply
 * retried later. A library write refused by the browser also throws, since
 * carrying on would push changes the browser never kept.
 */
export async function syncOnce(
  api: JobsApi,
  userId: string,
  store: KeyValueStore = localStorage,
  { retryHeld = false }: { retryHeld?: boolean } = {},
): Promise<SyncResult> {
  const rows = await api.pull(pullFrom(readLedger(store).cursor));

  // Read after the await, so a save made while the pull was in flight is
  // part of what gets merged rather than overwritten.
  const merged = mergeRemote(readJobs(store), readLedger(store), rows);
  if (merged.changed.length > 0) {
    const failed = writeJobs(merged.jobs, store);
    if (failed) throw new Error(failed);
  }
  writeLedger(merged.ledger, store);

  // Jobs the plan had no room for wait here until a place could have opened:
  // a delete on either side, or a new plan.
  const pending = merged.ledger.pending;
  const sendHeld =
    retryHeld || Object.values(pending).some((p) => p.op === 'delete') || merged.changed.some((id) => !merged.jobs[id]);
  const outgoing = outgoingRows(merged.jobs, merged.ledger, userId)
    .filter((r) => sendHeld || !pending[r.id]?.held)
    // Deletes first, so the places they free are there for the rest; then the
    // newest work, so that is what goes up when there isn't room for all.
    .sort((a, b) => Number(b.deleted) - Number(a.deleted) || time(b.updated_at) - time(a.updated_at));
  let pushed = 0;
  for (let i = 0; i < outgoing.length; i += PUSH_BATCH) {
    const batch = outgoing.slice(i, i + PUSH_BATCH);
    const kept = await api.push(batch);
    const keptIds = kept ? new Set(kept) : null;
    // Clear only what was sent. A job saved again mid-push stays pending.
    const ledger = readLedger(store);
    for (const row of batch) {
      const pend = ledger.pending[row.id];
      if (pend && pend.op === (row.deleted ? 'delete' : 'upsert') && pend.at === row.updated_at) {
        if (!keptIds || keptIds.has(row.id)) delete ledger.pending[row.id];
        else ledger.pending[row.id] = { ...pend, held: true };
      }
    }
    writeLedger(ledger, store);
    pushed += keptIds ? batch.filter((r) => keptIds.has(r.id)).length : batch.length;
  }

  const held = Object.values(readLedger(store).pending).filter((p) => p.held).length;
  return { changed: merged.changed, pushed, ...(held ? { held } : {}) };
}
