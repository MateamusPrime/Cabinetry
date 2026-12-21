// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { makeClient } from '../../domain/clients';
import { readJobs } from '../../store/jobLibrary';
import { liveClients, readClients, useClients, writeClients } from '../../store/clients';
import { useProject } from '../../store/useProject';
import { syncClients } from '../clients';
import { createSupabase } from '../supabase';
import { resetSyncForTests, useSync } from '../useSync';
import { fakeSupabase, MemoryStore } from './fakeSupabase';

/**
 * Clients follow the account like jobs do: newest save wins, deletes travel,
 * and a server set up before the clients table existed keeps syncing jobs.
 */

const configure = () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test/');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
};

async function signIn(server: ReturnType<typeof fakeSupabase>, email = 'matt@example.com') {
  useSync.getState().init({ fetch: server.fetch });
  await act(async () => {
    expect(await useSync.getState().sendLink(email)).toBeNull();
    expect(await useSync.getState().verifyCode('123456')).toBeNull();
    await useSync.getState().syncNow();
  });
}

const tyler = { street: '1 Elm St', unit: '', city: 'Tyler', state: 'TX', zip: '75701' };

/** A second browser: its own storage, the same server and account. */
function otherBrowser(server: ReturnType<typeof fakeSupabase>) {
  const store = new MemoryStore();
  const api = createSupabase({ url: 'https://db.example.test', anonKey: 'anon-key' }, server.fetch);
  const token = server.issue(server.signUp('matt@example.com'), 'matt@example.com').access_token;
  const userId = server.signUp('matt@example.com');
  const run = () =>
    syncClients({ pull: (since) => api.pullClients(token, since), push: (rows) => api.pushClients(token, rows) }, userId, store);
  return { store, run };
}

beforeEach(() => {
  localStorage.clear();
  resetSyncForTests();
  useClients.setState({ clients: {}, cloud: 'local' });
  useProject.getState().newProject('Miller Kitchen');
});

afterEach(() => {
  resetSyncForTests();
  vi.unstubAllEnvs();
});

describe('client sync', () => {
  it('sends each address part to its own column and brings the client down elsewhere', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    useClients.getState().save(makeClient('c1', { name: 'Dave Miller', phone: '903-555-0100', address: tyler }));
    await act(async () => {
      await useSync.getState().syncNow();
    });

    const row = [...server.clients.values()][0];
    expect(row).toMatchObject({ id: 'c1', name: 'Dave Miller', street: '1 Elm St', city: 'Tyler', state: 'TX', zip: '75701', deleted: false });
    expect(useClients.getState().cloud).toBe('synced');

    const b = otherBrowser(server);
    expect(await b.run()).toMatchObject({ status: 'done', changed: true });
    expect(liveClients(readClients(b.store))).toEqual([
      expect.objectContaining({ id: 'c1', name: 'Dave Miller', phone: '903-555-0100', address: tyler }),
    ]);
  });

  it('carries a delete to the other device', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    useClients.getState().save(makeClient('c1', { name: 'Dave Miller' }));
    await act(async () => {
      await useSync.getState().syncNow();
    });
    const b = otherBrowser(server);
    await b.run();
    expect(liveClients(readClients(b.store))).toHaveLength(1);

    useClients.getState().remove('c1');
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect([...server.clients.values()][0].deleted).toBe(true);
    await b.run();
    expect(liveClients(readClients(b.store))).toHaveLength(0);
  });

  it('lets the newer edit win whichever device syncs last', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    const b = otherBrowser(server);
    // The other device saved first...
    writeClients(
      { c1: { savedAt: '2026-12-01T00:00:00.000Z', data: makeClient('c1', { name: 'Old name' }) } },
      b.store,
    );
    b.store.setItem('cabinetry.clients.sync.v1', JSON.stringify({ cursor: null, pending: { c1: '2026-12-01T00:00:00.000Z' } }));
    // ...this one saved later but syncs first.
    useClients.getState().save(makeClient('c1', { name: 'New name' }));
    await act(async () => {
      await useSync.getState().syncNow();
    });
    await b.run();
    expect([...server.clients.values()][0].name).toBe('New name');
    expect(liveClients(readClients(b.store))[0].name).toBe('New name');
  });

  it('uploads clients made while signed out at the first sign-in', async () => {
    configure();
    useClients.getState().save(makeClient('c1', { name: 'Offline Client' }));
    const server = fakeSupabase();
    await signIn(server);
    expect([...server.clients.values()].map((r) => r.name)).toEqual(['Offline Client']);
  });

  it('keeps clients in this browser and jobs syncing when the server has no clients table yet', async () => {
    configure();
    const server = fakeSupabase({ noClientsTable: true });
    await signIn(server);
    useClients.getState().save(makeClient('c1', { name: 'Dave Miller' }));
    useProject.getState().saveJob();
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useSync.getState().status).toBe('idle');
    expect(useClients.getState().cloud).toBe('missing');
    expect(liveClients(readClients())).toHaveLength(1);
    expect(server.rows.size).toBe(Object.keys(readJobs()).length);
  });

  it('works with no account at all', () => {
    expect(useClients.getState().save(makeClient('c1', { name: 'Local only' }))).toBeNull();
    expect(liveClients(readClients()).map((c) => c.name)).toEqual(['Local only']);
  });
});
