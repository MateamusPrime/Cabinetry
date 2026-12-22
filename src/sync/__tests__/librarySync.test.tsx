// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { makeLibraryCabinet } from '../../domain/cabinetLibrary';
import { liveLibrary, readLibrary, useCabinetLibrary } from '../../store/cabinetLibrary';
import { readJobs } from '../../store/jobLibrary';
import { useProject } from '../../store/useProject';
import { syncLibrary } from '../cabinetLibrary';
import { createSupabase } from '../supabase';
import { resetSyncForTests, useSync } from '../useSync';
import { fakeSupabase, MemoryStore } from './fakeSupabase';

/**
 * My cabinets follow the account like clients do: newest save wins, deletes
 * travel, and a server without the table yet keeps syncing jobs.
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

function otherBrowser(server: ReturnType<typeof fakeSupabase>) {
  const store = new MemoryStore();
  const api = createSupabase({ url: 'https://db.example.test', anonKey: 'anon-key' }, server.fetch);
  const token = server.issue(server.signUp('matt@example.com'), 'matt@example.com').access_token;
  const userId = server.signUp('matt@example.com');
  const run = () =>
    syncLibrary({ pull: (since) => api.pullLibrary(token, since), push: (rows) => api.pushLibrary(token, rows) }, userId, store);
  return { store, run };
}

function savedCabinet(name: string) {
  const st = useProject.getState();
  st.addCabinet('custom-base');
  const cab = st.project.cabinets.at(-1) ?? useProject.getState().project.cabinets.at(-1)!;
  return makeLibraryCabinet(useProject.getState().project.cabinets.find((c) => c.id === cab.id)!, name);
}

beforeEach(() => {
  localStorage.clear();
  resetSyncForTests();
  useCabinetLibrary.setState({ items: {}, cloud: 'local' });
  useProject.getState().newProject('Library sync');
  useProject.getState().setActiveWall(useProject.getState().project.room.walls[0].id);
});

afterEach(() => {
  resetSyncForTests();
  vi.unstubAllEnvs();
});

describe('My cabinets sync', () => {
  it('sends a saved cabinet up whole and brings it down on another device', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    const item = savedCabinet('Open bookcase');
    useCabinetLibrary.getState().save(item);
    await act(async () => {
      await useSync.getState().syncNow();
    });
    const row = [...server.library.values()][0];
    expect(row).toMatchObject({ id: item.id, name: 'Open bookcase', cabinet_type: 'base', deleted: false });
    expect(useCabinetLibrary.getState().cloud).toBe('synced');

    const b = otherBrowser(server);
    expect(await b.run()).toMatchObject({ status: 'done', changed: true });
    const there = liveLibrary(readLibrary(b.store));
    expect(there.map((c) => c.name)).toEqual(['Open bookcase']);
    expect(there[0].cabinet.design!.parts).toHaveLength(item.cabinet.design!.parts.length);
  });

  it('carries a delete and a rename to the other device', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    const item = savedCabinet('Spice base');
    useCabinetLibrary.getState().save(item);
    await act(async () => {
      await useSync.getState().syncNow();
    });
    const b = otherBrowser(server);
    await b.run();
    useCabinetLibrary.getState().rename(item.id, 'Spice pullout');
    await act(async () => {
      await useSync.getState().syncNow();
    });
    await b.run();
    expect(liveLibrary(readLibrary(b.store))[0].name).toBe('Spice pullout');
    useCabinetLibrary.getState().remove(item.id);
    await act(async () => {
      await useSync.getState().syncNow();
    });
    await b.run();
    expect(liveLibrary(readLibrary(b.store))).toHaveLength(0);
  });

  it('uploads cabinets saved while signed out at the first sign-in', async () => {
    configure();
    useCabinetLibrary.getState().save(savedCabinet('Offline box'));
    const server = fakeSupabase();
    await signIn(server);
    expect([...server.library.values()].map((r) => r.name)).toEqual(['Offline box']);
  });

  it('keeps them in this browser and jobs syncing when the server has no table yet', async () => {
    configure();
    const server = fakeSupabase({ noLibraryTable: true });
    await signIn(server);
    useCabinetLibrary.getState().save(savedCabinet('Local only'));
    useProject.getState().saveJob();
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useSync.getState().status).toBe('idle');
    expect(useCabinetLibrary.getState().cloud).toBe('missing');
    expect(liveLibrary(readLibrary())).toHaveLength(1);
    expect(server.rows.size).toBe(Object.keys(readJobs()).length);
  });
});
