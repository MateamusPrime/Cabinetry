import { normalizeClient, type Client } from '../domain/clients';
import {
  readClientLedger,
  readClients,
  writeClientLedger,
  writeClients,
  type ClientLedger,
  type ClientStore,
} from '../store/clients';
import type { KeyValueStore } from '../store/jobLibrary';
import { SupabaseError } from './supabase';

/**
 * Client list sync: one row per client, newest save wins, deletes kept as
 * tombstones — the same rules as jobs.
 *
 * Each part of the address is its own column on the server, so the list can
 * be searched and sorted by city, state or ZIP right in the database.
 *
 * The table arrived after job sync did, so a server set up earlier may not
 * have it yet. That is reported as `missing` and job sync carries on.
 */

/** One row of cabinetry.clients as the API returns it. */
export interface RemoteClient {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  street: string;
  unit: string;
  city: string;
  state: string;
  zip: string;
  notes: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
  synced_at: string;
}

export type OutgoingClient = Omit<RemoteClient, 'synced_at'> & { user_id: string };

export const CLIENT_COLUMNS =
  'id,name,company,phone,email,street,unit,city,state,zip,notes,created_at,updated_at,deleted,synced_at';

export interface ClientsApi {
  pull(since: string | null): Promise<RemoteClient[]>;
  push(rows: OutgoingClient[]): Promise<void>;
}

export type ClientsSyncResult = { status: 'missing' } | { status: 'done'; changed: boolean; pushed: number };

const PULL_OVERLAP_MS = 60_000;
const PUSH_BATCH = 50;
const time = (s: string) => Date.parse(s) || 0;

export function fromRow(row: RemoteClient): Client {
  return normalizeClient({
    id: row.id,
    name: row.name,
    company: row.company,
    phone: row.phone,
    email: row.email,
    address: { street: row.street, unit: row.unit, city: row.city, state: row.state, zip: row.zip },
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function toRow(userId: string, id: string, savedAt: string, c: Client | null): OutgoingClient {
  return {
    user_id: userId,
    id,
    name: c?.name ?? '',
    company: c?.company ?? '',
    phone: c?.phone ?? '',
    email: c?.email ?? '',
    street: c?.address.street ?? '',
    unit: c?.address.unit ?? '',
    city: c?.address.city ?? '',
    state: c?.address.state ?? '',
    zip: c?.address.zip ?? '',
    notes: c?.notes ?? '',
    created_at: c?.createdAt ?? savedAt,
    updated_at: savedAt,
    deleted: !c,
  };
}

/** Fold pulled rows into the local list. Pure. */
export function mergeClients(
  clients: ClientStore,
  ledger: ClientLedger,
  rows: RemoteClient[],
): { clients: ClientStore; ledger: ClientLedger; changed: boolean } {
  const next: ClientStore = { ...clients };
  const l: ClientLedger = { cursor: ledger.cursor, pending: { ...ledger.pending } };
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
  return { clients: next, ledger: l, changed };
}

/** Pull, merge, push. Throws on network or server trouble other than a missing table. */
export async function syncClients(
  api: ClientsApi,
  userId: string,
  store?: KeyValueStore | null,
): Promise<ClientsSyncResult> {
  const read = () => (store === undefined ? readClients() : readClients(store));
  const readL = () => (store === undefined ? readClientLedger() : readClientLedger(store));
  const writeL = (l: ClientLedger) => (store === undefined ? writeClientLedger(l) : writeClientLedger(l, store));

  try {
    const cursor = readL().cursor;
    const since = cursor ? new Date(Math.max(0, time(cursor) - PULL_OVERLAP_MS)).toISOString() : null;
    const rows = await api.pull(since);
    const merged = mergeClients(read(), readL(), rows);
    if (merged.changed) {
      const failed = store === undefined ? writeClients(merged.clients) : writeClients(merged.clients, store);
      if (failed) throw new Error(failed);
    }
    writeL(merged.ledger);

    const outgoing = Object.entries(merged.ledger.pending)
      .filter(([id]) => merged.clients[id])
      .map(([id]) => toRow(userId, id, merged.clients[id].savedAt, merged.clients[id].data));
    let pushed = 0;
    for (let i = 0; i < outgoing.length; i += PUSH_BATCH) {
      const batch = outgoing.slice(i, i + PUSH_BATCH);
      await api.push(batch);
      // Clear only what was sent; a client saved again mid-push stays pending.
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
export function queueAllClients(store?: KeyValueStore | null): void {
  const clients = store === undefined ? readClients() : readClients(store);
  const l = store === undefined ? readClientLedger() : readClientLedger(store);
  for (const [id, r] of Object.entries(clients)) if (!l.pending[id]) l.pending[id] = r.savedAt;
  l.cursor = null;
  if (store === undefined) writeClientLedger(l);
  else writeClientLedger(l, store);
}
