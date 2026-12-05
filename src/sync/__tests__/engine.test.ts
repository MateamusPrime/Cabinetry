import { describe, expect, it } from 'vitest';
import { makeProject } from '../../domain/defaults';
import type { Project } from '../../domain/types';
import { readJobs, writeJobs, type JobStore } from '../../store/jobLibrary';
import { mergeRemote, outgoingRows, pullFrom, syncOnce, PUSH_BATCH, type JobsApi, type RemoteJob } from '../engine';
import { emptyLedger, markPending, readLedger } from '../ledger';
import { createSupabase } from '../supabase';
import { fakeSupabase, MemoryStore } from './fakeSupabase';

const T = (min: number) => new Date(Date.parse('2026-12-01T12:00:00Z') + min * 60_000).toISOString();

function job(name: string, id = name.toLowerCase()): Project {
  const p = makeProject(name);
  p.id = id;
  return p;
}

const row = (p: Project, updated: string, synced: string, deleted = false): RemoteJob => ({
  id: p.id,
  name: p.name,
  client: p.client,
  data: deleted ? null : p,
  updated_at: updated,
  deleted,
  synced_at: synced,
});

describe('mergeRemote', () => {
  it('adds a job saved on another device', () => {
    const a = job('Miller');
    const out = mergeRemote({}, emptyLedger(), [row(a, T(1), T(2))]);
    expect(out.jobs.miller.data.name).toBe('Miller');
    expect(out.changed).toEqual(['miller']);
    expect(out.ledger.cursor).toBe(T(2));
  });

  it('takes the newer remote copy over an older local one', () => {
    const local: JobStore = { miller: { savedAt: T(1), data: job('Miller') } };
    const remote = job('Miller');
    remote.client = 'Dave';
    const out = mergeRemote(local, emptyLedger(), [row(remote, T(5), T(6))]);
    expect(out.jobs.miller.data.client).toBe('Dave');
    expect(out.changed).toEqual(['miller']);
  });

  it('keeps a newer local copy and queues it for upload', () => {
    const mine = job('Miller');
    mine.client = 'local';
    const out = mergeRemote({ miller: { savedAt: T(9), data: mine } }, emptyLedger(), [row(job('Miller'), T(5), T(6))]);
    expect(out.jobs.miller.data.client).toBe('local');
    expect(out.changed).toEqual([]);
    expect(out.ledger.pending.miller).toEqual({ op: 'upsert', at: T(9) });
  });

  it('clears a pending upload once the server holds that exact save', () => {
    const p = job('Miller');
    const ledger = { cursor: null, pending: { miller: { op: 'upsert' as const, at: T(3) } } };
    const out = mergeRemote({ miller: { savedAt: T(3), data: p } }, ledger, [row(p, T(3), T(4))]);
    expect(out.ledger.pending).toEqual({});
    expect(out.changed).toEqual([]);
  });

  it('removes a job deleted on another device', () => {
    const p = job('Miller');
    const out = mergeRemote({ miller: { savedAt: T(1), data: p } }, emptyLedger(), [row(p, T(5), T(6), true)]);
    expect(out.jobs.miller).toBeUndefined();
    expect(out.changed).toEqual(['miller']);
  });

  it('keeps a job edited here after it was deleted elsewhere', () => {
    const p = job('Miller');
    const ledger = { cursor: null, pending: { miller: { op: 'upsert' as const, at: T(9) } } };
    const out = mergeRemote({ miller: { savedAt: T(9), data: p } }, ledger, [row(p, T(5), T(6), true)]);
    expect(out.jobs.miller).toBeDefined();
    expect(out.ledger.pending.miller.op).toBe('upsert');
  });

  it('does not bring back a job deleted here after the server copy was saved', () => {
    const ledger = { cursor: null, pending: { miller: { op: 'delete' as const, at: T(9) } } };
    const out = mergeRemote({}, ledger, [row(job('Miller'), T(5), T(6))]);
    expect(out.jobs.miller).toBeUndefined();
    expect(out.ledger.pending.miller.op).toBe('delete');
  });

  it('lets a newer remote save win over an older local delete', () => {
    const ledger = { cursor: null, pending: { miller: { op: 'delete' as const, at: T(2) } } };
    const out = mergeRemote({}, ledger, [row(job('Miller'), T(5), T(6))]);
    expect(out.jobs.miller).toBeDefined();
    expect(out.ledger.pending.miller).toBeUndefined();
  });

  it('ignores a live row with no usable project in it', () => {
    const bad = { ...row(job('Miller'), T(5), T(6)), data: { nope: true } as unknown as Project };
    const out = mergeRemote({}, emptyLedger(), [bad]);
    expect(out.jobs).toEqual({});
    expect(out.ledger.cursor).toBe(T(6));
  });

  it('advances the cursor by time, not by string order', () => {
    const p = job('Miller');
    const out = mergeRemote({}, { cursor: '2026-12-01T12:10:00.000Z', pending: {} }, [
      row(p, T(1), '2026-12-01T12:05:00+00:00'),
    ]);
    expect(out.ledger.cursor).toBe('2026-12-01T12:10:00.000Z');
  });
});

describe('outgoingRows and pullFrom', () => {
  it('builds upserts from the library and tombstones from deletes', () => {
    const p = job('Miller');
    p.client = 'Dave';
    const rows = outgoingRows(
      { miller: { savedAt: T(1), data: p } },
      { cursor: null, pending: { miller: { op: 'upsert', at: T(1) }, gone: { op: 'delete', at: T(2) }, lost: { op: 'upsert', at: T(3) } } },
      'u1',
    );
    expect(rows).toEqual([
      { user_id: 'u1', id: 'miller', name: 'Miller', client: 'Dave', data: p, updated_at: T(1), deleted: false },
      { user_id: 'u1', id: 'gone', name: '', client: '', data: null, updated_at: T(2), deleted: true },
    ]);
  });

  it('starts each pull a minute behind the cursor', () => {
    expect(pullFrom(null)).toBeNull();
    expect(pullFrom(T(10))).toBe(T(9));
  });
});

describe('syncOnce against a server', () => {
  async function device(server: ReturnType<typeof fakeSupabase>, email: string) {
    const store = new MemoryStore();
    const api = createSupabase({ url: 'https://db.example.test', anonKey: 'anon' }, server.fetch);
    server.signUp(email);
    const s = await api.verifyEmailCode(email, '123456');
    const jobsApi: JobsApi = {
      pull: (since) => api.pullJobs(s.accessToken, since),
      push: (rows) => api.pushJobs(s.accessToken, rows),
    };
    const save = (p: Project, at: string) => {
      const jobs = readJobs(store);
      jobs[p.id] = { savedAt: at, data: p };
      expect(writeJobs(jobs, store)).toBeNull();
      markPending(p.id, 'upsert', at, store);
    };
    const remove = (id: string, at: string) => {
      const jobs = readJobs(store);
      delete jobs[id];
      writeJobs(jobs, store);
      markPending(id, 'delete', at, store);
    };
    return { store, sync: () => syncOnce(jobsApi, s.user.id, store), save, remove, userId: s.user.id };
  }

  it('carries a job from one browser to another, and its delete back', async () => {
    const server = fakeSupabase();
    const shop = await device(server, 'matt@example.com');
    const home = await device(server, 'matt@example.com');

    shop.save(job('Miller'), T(1));
    expect(await shop.sync()).toEqual({ changed: [], pushed: 1 });
    expect(readLedger(shop.store).pending).toEqual({});

    expect((await home.sync()).changed).toEqual(['miller']);
    expect(readJobs(home.store).miller.data.name).toBe('Miller');

    home.remove('miller', T(5));
    await home.sync();
    expect((await shop.sync()).changed).toEqual(['miller']);
    expect(readJobs(shop.store).miller).toBeUndefined();
  });

  it('settles an edit made on both browsers offline by the newer save', async () => {
    const server = fakeSupabase();
    const shop = await device(server, 'matt@example.com');
    const home = await device(server, 'matt@example.com');
    shop.save(job('Miller'), T(1));
    await shop.sync();
    await home.sync();

    const older = job('Miller');
    older.client = 'from the shop';
    const newer = job('Miller');
    newer.client = 'from home';
    home.save(newer, T(20));
    shop.save(older, T(10));

    // The older save happens to reach the server last. It must not win.
    await home.sync();
    await shop.sync();
    await home.sync();

    expect(readJobs(shop.store).miller.data.client).toBe('from home');
    expect(readJobs(home.store).miller.data.client).toBe('from home');
    expect([...server.rows.values()][0].data?.client).toBe('from home');
  });

  it('keeps two accounts apart', async () => {
    const server = fakeSupabase();
    const matt = await device(server, 'matt@example.com');
    const other = await device(server, 'someone@example.com');
    matt.save(job('Miller'), T(1));
    await matt.sync();
    expect(await other.sync()).toEqual({ changed: [], pushed: 0 });
    expect(readJobs(other.store)).toEqual({});
  });

  it('pushes a big library in batches', async () => {
    const server = fakeSupabase();
    const shop = await device(server, 'matt@example.com');
    const n = PUSH_BATCH * 2 + 3;
    for (let i = 0; i < n; i++) shop.save(job(`Job ${i}`, `j${i}`), T(i));
    expect((await shop.sync()).pushed).toBe(n);
    expect(server.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/rest/')).length).toBe(3);
    expect(server.rows.size).toBe(n);
  });

  it('leaves everything pending when the connection drops, and catches up later', async () => {
    const server = fakeSupabase();
    const shop = await device(server, 'matt@example.com');
    shop.save(job('Miller'), T(1));
    server.setOffline(true);
    await expect(shop.sync()).rejects.toThrow();
    expect(readLedger(shop.store).pending.miller).toBeDefined();
    expect(readJobs(shop.store).miller).toBeDefined();

    server.setOffline(false);
    expect((await shop.sync()).pushed).toBe(1);
    expect(readLedger(shop.store).pending).toEqual({});
  });

  it('keeps a job saved again during the push pending for the next pass', async () => {
    const server = fakeSupabase();
    const shop = await device(server, 'matt@example.com');
    shop.save(job('Miller'), T(1));
    const api: JobsApi = {
      pull: async () => [],
      push: async () => {
        shop.save(job('Miller'), T(2));
      },
    };
    await syncOnce(api, shop.userId, shop.store);
    expect(readLedger(shop.store).pending.miller).toEqual({ op: 'upsert', at: T(2) });
  });
});
