import { create } from 'zustand';
import { normalizeClient, type Client } from '../domain/clients';
import type { KeyValueStore } from './jobLibrary';

/**
 * The client list as it sits in browser storage, and the store the screens
 * read it through.
 *
 * Like the job library, this browser's copy is the working copy and works
 * with no account at all. Signed in, it syncs to the cabinetry.clients table
 * (see src/sync/clients.ts). A delete leaves a record with no data behind, so
 * the delete reaches other devices the same way a save does.
 */

export const CLIENTS_KEY = 'cabinetry.clients.v1';
export const CLIENTS_SYNC_KEY = 'cabinetry.clients.sync.v1';

export interface ClientRecord {
  /** When the client was last saved or deleted here. Newest wins across devices. */
  savedAt: string;
  /** Null once deleted. */
  data: Client | null;
}

export type ClientStore = Record<string, ClientRecord>;

export interface ClientLedger {
  /** synced_at of the newest row pulled so far. */
  cursor: string | null;
  /** Records the server has not seen yet, by id, with the savedAt to send. */
  pending: Record<string, string>;
}

const storage = (): KeyValueStore | null => (typeof localStorage === 'undefined' ? null : localStorage);

export function readClients(store: KeyValueStore | null = storage()): ClientStore {
  if (!store) return {};
  try {
    const raw = JSON.parse(store.getItem(CLIENTS_KEY) ?? '{}') as ClientStore;
    const out: ClientStore = {};
    for (const [id, r] of Object.entries(raw ?? {})) {
      if (!r || typeof r.savedAt !== 'string') continue;
      out[id] = { savedAt: r.savedAt, data: r.data ? normalizeClient({ ...r.data, id }) : null };
    }
    return out;
  } catch {
    return {};
  }
}

export function writeClients(clients: ClientStore, store: KeyValueStore | null = storage()): string | null {
  if (!store) return 'Browser storage is not available.';
  try {
    store.setItem(CLIENTS_KEY, JSON.stringify(clients));
    return null;
  } catch (e) {
    const err = e as Error;
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      return 'Browser storage is full, so the client was not saved.';
    }
    return `Could not save the client list: ${err.message}`;
  }
}

export function readClientLedger(store: KeyValueStore | null = storage()): ClientLedger {
  if (!store) return { cursor: null, pending: {} };
  try {
    const l = JSON.parse(store.getItem(CLIENTS_SYNC_KEY) ?? '{}') as Partial<ClientLedger>;
    return { cursor: typeof l.cursor === 'string' ? l.cursor : null, pending: { ...(l.pending ?? {}) } };
  } catch {
    return { cursor: null, pending: {} };
  }
}

export function writeClientLedger(l: ClientLedger, store: KeyValueStore | null = storage()): void {
  try {
    store?.setItem(CLIENTS_SYNC_KEY, JSON.stringify(l));
  } catch {
    /* the next sync pass simply sends more than it needs to */
  }
}

/** The clients still on the list, deleted ones left out. */
export const liveClients = (clients: ClientStore): Client[] =>
  Object.values(clients)
    .map((r) => r.data)
    .filter((c): c is Client => !!c);

/**
 * Whether the client list has reached the account.
 * `local`: not synced (signed out, or sync is off for this copy).
 * `missing`: the server has no clients table yet.
 */
export type ClientsCloud = 'local' | 'synced' | 'missing';

/** Called when the list changes here, so sync can push it. */
let onLocalChange: (() => void) | null = null;
export function onClientsSaved(fn: (() => void) | null) {
  onLocalChange = fn;
}

interface ClientsState {
  clients: ClientStore;
  cloud: ClientsCloud;
  /** Re-read from storage, after a sync brought in changes. */
  reload: () => void;
  /** Save a new or changed client; returns an error message when storage refused. */
  save: (client: Client) => string | null;
  remove: (id: string) => string | null;
  setCloud: (c: ClientsCloud) => void;
}

function change(id: string, data: Client | null): { clients: ClientStore } | string {
  const clients = readClients();
  const savedAt = new Date().toISOString();
  clients[id] = { savedAt, data: data ? { ...data, updatedAt: savedAt } : null };
  const failed = writeClients(clients);
  if (failed) return failed;
  const ledger = readClientLedger();
  ledger.pending[id] = savedAt;
  writeClientLedger(ledger);
  return { clients };
}

export const useClients = create<ClientsState>((set) => ({
  clients: readClients(),
  cloud: 'local',
  reload: () => set({ clients: readClients() }),
  save: (client) => {
    const r = change(client.id, client);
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
