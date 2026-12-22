import { normalizeLibraryCabinet, type CabinetTemplate, type LibraryCabinet } from '../domain/cabinetLibrary';
import {
  readLibrary,
  readLibraryLedger,
  writeLibrary,
  writeLibraryLedger,
  type LibraryLedger,
  type LibraryStore,
} from '../store/cabinetLibrary';
import type { KeyValueStore } from '../store/jobLibrary';
import { SupabaseError } from './supabase';

/**
 * My cabinets sync: one row per saved cabinet, newest save wins, deletes kept
 * as tombstones — the same rules as jobs and clients.
 *
 * The table arrived after job sync did, so a server set up earlier may not
 * have it yet. That is reported as `missing` and job sync carries on.
 */

/** One row of cabinetry.cabinet_library as the API returns it. */
export interface RemoteLibraryCabinet {
  id: string;
  name: string;
  cabinet_type: string;
  data: CabinetTemplate | null;
  created_at: string;
  updated_at: string;
  deleted: boolean;
  synced_at: string;
}

export type OutgoingLibraryCabinet = Omit<RemoteLibraryCabinet, 'synced_at'> & { user_id: string };

export const LIBRARY_COLUMNS = 'id,name,cabinet_type,data,created_at,updated_at,deleted,synced_at';

export interface LibraryApi {
  pull(since: string | null): Promise<RemoteLibraryCabinet[]>;
  push(rows: OutgoingLibraryCabinet[]): Promise<void>;
}

export type LibrarySyncResult = { status: 'missing' } | { status: 'done'; changed: boolean; pushed: number };

const PULL_OVERLAP_MS = 60_000;
const PUSH_BATCH = 25;
const time = (s: string) => Date.parse(s) || 0;

export function fromRow(row: RemoteLibraryCabinet): LibraryCabinet | null {
  return normalizeLibraryCabinet(
    {
      id: row.id,
      name: row.name,
      type: row.cabinet_type,
      cabinet: row.data,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    row.id,
  );
}

export function toRow(userId: string, id: string, savedAt: string, c: LibraryCabinet | null): OutgoingLibraryCabinet {
  return {
    user_id: userId,
    id,
    name: c?.name ?? '',
    cabinet_type: c?.type ?? '',
    data: c?.cabinet ?? null,
    created_at: c?.createdAt ?? savedAt,
    updated_at: savedAt,
    deleted: !c,
  };
}

/** Fold pulled rows into the local library. Pure. */
export function mergeLibrary(
  items: LibraryStore,
  ledger: LibraryLedger,
  rows: RemoteLibraryCabinet[],
): { items: LibraryStore; ledger: LibraryLedger; changed: boolean } {
  const next: LibraryStore = { ...items };
  const l: LibraryLedger = { cursor: ledger.cursor, pending: { ...ledger.pending } };
  let changed = false;
  for (const row of rows) {
    if (!l.cursor || time(row.synced_at) > time(l.cursor)) l.cursor = row.synced_at;
    const local = next[row.id];
    const remoteAt = time(row.updated_at);
    const localAt = local ? time(local.savedAt) : -1;
    if (remoteAt > localAt) {
      next[row.id] = { savedAt: new Date(remoteAt).toISOString(), data: row.deleted ? null : fromRow(row) };
      delete l.pending[row.id];
      changed = true;
    } else if (remoteAt === localAt) {
      delete l.pending[row.id];
    } else if (!l.pending[row.id]) {
      l.pending[row.id] = local!.savedAt;
    }
  }
  return { items: next, ledger: l, changed };
}

/** Pull, merge, push. Throws on network or server trouble other than a missing table. */
export async function syncLibrary(api: LibraryApi, userId: string, store?: KeyValueStore | null): Promise<LibrarySyncResult> {
  const read = () => (store === undefined ? readLibrary() : readLibrary(store));
  const readL = () => (store === undefined ? readLibraryLedger() : readLibraryLedger(store));
  const writeL = (l: LibraryLedger) => (store === undefined ? writeLibraryLedger(l) : writeLibraryLedger(l, store));

  try {
    const cursor = readL().cursor;
    const since = cursor ? new Date(Math.max(0, time(cursor) - PULL_OVERLAP_MS)).toISOString() : null;
    const rows = await api.pull(since);
    const merged = mergeLibrary(read(), readL(), rows);
    if (merged.changed) {
      const failed = store === undefined ? writeLibrary(merged.items) : writeLibrary(merged.items, store);
      if (failed) throw new Error(failed);
    }
    writeL(merged.ledger);

    const outgoing = Object.entries(merged.ledger.pending)
      .filter(([id]) => merged.items[id])
      .map(([id]) => toRow(userId, id, merged.items[id].savedAt, merged.items[id].data));
    let pushed = 0;
    for (let i = 0; i < outgoing.length; i += PUSH_BATCH) {
      const batch = outgoing.slice(i, i + PUSH_BATCH);
      await api.push(batch);
      // Clear only what was sent; a cabinet saved again mid-push stays pending.
      const l = readL();
      for (const row of batch) if (l.pending[row.id] === row.updated_at) delete l.pending[row.id];
      writeL(l);
      pushed += batch.length;
    }
    return { status: 'done', changed: merged.changed, pushed };
  } catch (e) {
    if (e instanceof SupabaseError && e.status === 404) return { status: 'missing' };
    throw e;
  }
}

/** On sign-in, everything already in this browser goes up with the first sync. */
export function queueAllLibrary(store?: KeyValueStore | null): void {
  const items = store === undefined ? readLibrary() : readLibrary(store);
  const l = store === undefined ? readLibraryLedger() : readLibraryLedger(store);
  for (const [id, r] of Object.entries(items)) if (!l.pending[id]) l.pending[id] = r.savedAt;
  l.cursor = null;
  if (store === undefined) writeLibraryLedger(l);
  else writeLibraryLedger(l, store);
}
