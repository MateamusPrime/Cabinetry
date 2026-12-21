// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useProject } from '../../store/useProject';
import { readJobs } from '../../store/jobLibrary';
import { readStandards, useShopStandards } from '../../store/shopStandards';
import { standardsFrom } from '../../domain/shopStandards';
import { ShopStandardsPanel } from '../../components/ShopStandardsPanel';
import { resetSyncForTests, useSync } from '../useSync';
import { syncStandards } from '../standards';
import { createSupabase } from '../supabase';
import { fakeSupabase, MemoryStore } from './fakeSupabase';

/**
 * Shop standards follow the account: saved on one device, every new job on
 * another starts from them. A server set up before the standards table
 * existed keeps syncing jobs and says what it is missing.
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

const dadoShop = () => {
  const p = JSON.parse(JSON.stringify(useProject.getState().project));
  p.defaults.carcassJoinery = 'dado';
  p.labor.shopRatePerHour = 95;
  return standardsFrom(p);
};

beforeEach(() => {
  localStorage.clear();
  resetSyncForTests();
  useShopStandards.setState({ record: null, cloud: 'local' });
  useProject.getState().newProject('Miller Kitchen');
});

afterEach(() => {
  cleanup();
  resetSyncForTests();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('shop standards sync', () => {
  it('go up with the next sync and come down on another device', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    useShopStandards.getState().set(dadoShop());
    await act(async () => {
      await useSync.getState().syncNow();
    });
    const uid = server.signUp('matt@example.com');
    expect(server.standards.get(uid)?.data?.defaults.carcassJoinery).toBe('dado');
    expect(useShopStandards.getState().cloud).toBe('synced');

    // Another browser, signed in to the same account, with nothing saved.
    const other = new MemoryStore();
    const api = createSupabase({ url: 'https://db.example.test', anonKey: 'anon-key' }, server.fetch);
    const token = server.issue(uid, 'matt@example.com').access_token;
    const r = await syncStandards(
      { pull: () => api.pullStandards(token), push: (row) => api.pushStandards(token, row) },
      uid,
      other,
    );
    expect(r).toBe('pulled');
    expect(readStandards(other)?.data?.labor.shopRatePerHour).toBe(95);
  });

  it('bring a newer save from elsewhere into this browser, and new jobs use it', async () => {
    configure();
    const server = fakeSupabase();
    useShopStandards.getState().set(standardsFrom(useProject.getState().project));
    await signIn(server);
    const uid = server.signUp('matt@example.com');
    const later = new Date(Date.now() + 60_000).toISOString();
    server.standards.set(uid, { data: dadoShop(), updated_at: later, synced_at: later });

    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useShopStandards.getState().record?.data?.defaults.carcassJoinery).toBe('dado');
    useProject.getState().newProject('Next Job');
    expect(useProject.getState().project.defaults.carcassJoinery).toBe('dado');
  });

  it('send a clear to the account, so other devices stop using them too', async () => {
    configure();
    const server = fakeSupabase();
    await signIn(server);
    useShopStandards.getState().set(dadoShop());
    await act(async () => {
      await useSync.getState().syncNow();
    });
    await new Promise((r) => setTimeout(r, 5));
    useShopStandards.getState().set(null);
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(server.standards.get(server.signUp('matt@example.com'))?.data).toBeNull();
  });

  it('keep job sync working when the server has no standards table yet', async () => {
    configure();
    const server = fakeSupabase({ noStandardsTable: true });
    useShopStandards.getState().set(dadoShop());
    await signIn(server);
    expect(useSync.getState().status).toBe('idle');
    expect(useShopStandards.getState().cloud).toBe('missing');
    expect([...server.rows.values()].map((r) => r.name)).toEqual(['Miller Kitchen']);
    expect(readJobs()[useProject.getState().project.id]).toBeTruthy();

    render(<ShopStandardsPanel />);
    expect(screen.getByTestId('shop-standards').textContent).toContain('needs one setup step');
  });
});

describe('the Shop Standards panel', () => {
  it('saves the open job’s settings and says where they are kept', () => {
    render(<ShopStandardsPanel />);
    expect(screen.getByTestId('standards-status').textContent).toContain('None saved yet');
    fireEvent.click(screen.getByText('Save this job’s settings as my standards'));
    expect(screen.getByTestId('standards-status').textContent).toContain('Saved');
    expect(screen.getByTestId('shop-standards').textContent).toContain('Saved in this browser only.');
    expect(screen.getByTestId('standards-match').textContent).toContain('matches');
    expect(readStandards()?.data?.defaults).toEqual(useProject.getState().project.defaults);
  });

  it('asks before replacing, applies to a job that drifted, and clears', () => {
    useShopStandards.getState().set(dadoShop());
    render(<ShopStandardsPanel />);
    expect(screen.getByTestId('standards-match').textContent).toContain('differ');

    fireEvent.click(screen.getByText('Apply my standards to this job'));
    fireEvent.click(screen.getByText('Yes, apply them'));
    expect(useProject.getState().project.defaults.carcassJoinery).toBe('dado');
    expect(screen.getByTestId('standards-match').textContent).toContain('matches');

    act(() => {
      useProject.getState().updateDefaults({ carcassJoinery: 'butt' });
    });
    fireEvent.click(screen.getByText('Save this job’s settings as my standards'));
    expect(screen.getByText(/replaces your saved standards/)).toBeTruthy();
    fireEvent.click(screen.getByText('Yes, replace my standards'));
    expect(readStandards()?.data?.defaults.carcassJoinery).toBe('butt');

    fireEvent.click(screen.getByText('Clear my standards'));
    fireEvent.click(screen.getByText('Yes, clear them'));
    expect(readStandards()?.data).toBeNull();
    expect(screen.getByTestId('standards-status').textContent).toContain('None saved yet');
  });
});
