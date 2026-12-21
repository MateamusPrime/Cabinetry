import type { ShopStandards } from '../domain/shopStandards';
import { readStandards, writeStandards, type StandardsRecord } from '../store/shopStandards';
import type { KeyValueStore } from '../store/jobLibrary';
import { SupabaseError } from './supabase';

/**
 * Shop standards sync: one row per account, newest save wins.
 *
 * The table arrived after job sync did, so a server set up earlier may not
 * have it yet. That is reported as `missing` and job sync carries on.
 */

export interface RemoteStandards {
  data: ShopStandards | null;
  updated_at: string;
}

export interface OutgoingStandards extends RemoteStandards {
  user_id: string;
}

export interface StandardsApi {
  pull: () => Promise<RemoteStandards[]>;
  push: (row: OutgoingStandards) => Promise<void>;
}

export type StandardsSyncResult = 'missing' | 'pulled' | 'pushed' | 'same';

const time = (s: string) => Date.parse(s) || 0;

export async function syncStandards(
  api: StandardsApi,
  userId: string,
  store?: KeyValueStore | null,
): Promise<StandardsSyncResult> {
  let remote: RemoteStandards | undefined;
  try {
    remote = (await api.pull())[0];
  } catch (e) {
    if (e instanceof SupabaseError && e.status === 404) return 'missing';
    throw e;
  }
  const local: StandardsRecord | null = store === undefined ? readStandards() : readStandards(store);

  if (remote && (!local || time(remote.updated_at) > time(local.savedAt))) {
    const record = { savedAt: remote.updated_at, data: remote.data ?? null };
    const failed = store === undefined ? writeStandards(record) : writeStandards(record, store);
    if (failed) throw new Error(failed);
    return 'pulled';
  }
  if (local && (!remote || time(local.savedAt) > time(remote.updated_at))) {
    try {
      await api.push({ user_id: userId, data: local.data, updated_at: local.savedAt });
    } catch (e) {
      if (e instanceof SupabaseError && e.status === 404) return 'missing';
      throw e;
    }
    return 'pushed';
  }
  return 'same';
}
