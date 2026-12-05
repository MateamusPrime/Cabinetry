// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useProject } from '../../store/useProject';
import { readJobs, writeJobs } from '../../store/jobLibrary';
import { JobsPanel } from '../../components/JobsPanel';
import { readLedger } from '../ledger';
import { SESSION_KEY } from '../session';
import { isSyncActive, resetSyncForTests, useSync } from '../useSync';
import { fakeSupabase } from './fakeSupabase';

/**
 * Cloud sync from the app's side: switched off unless the build is given a
 * server, and with one, signing in, syncing, and coping when the server or
 * the connection goes away — without ever putting local work at risk.
 */

const configure = () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test/');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
};

/** Sign in through the Jobs panel, the way a person would. */
async function signInThroughPanel(email = 'matt@example.com') {
  fireEvent.change(screen.getByPlaceholderText('you@yourshop.com'), { target: { value: email } });
  fireEvent.click(screen.getByText('Email me a sign-in link'));
  await screen.findByPlaceholderText('123456');
  fireEvent.change(screen.getByPlaceholderText('123456'), { target: { value: '123 456' } });
  fireEvent.click(screen.getByText('Sign in'));
  await screen.findByTestId('sync-status');
  await act(async () => {
    await useSync.getState().syncNow();
  });
}

beforeEach(() => {
  localStorage.clear();
  resetSyncForTests();
  useProject.getState().newProject('Miller Kitchen');
});

afterEach(() => {
  cleanup();
  resetSyncForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('with no sync server configured', () => {
  it('stays off: no requests, no sync section, library works as before', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    useSync.getState().init();
    expect(useSync.getState().status).toBe('off');
    expect(isSyncActive()).toBe(false);

    render(<JobsPanel onClose={() => {}} />);
    expect(screen.queryByTestId('sync-section')).toBeNull();
    expect(screen.getByText(/use/).textContent).toContain('Save to library');

    fireEvent.click(screen.getByRole('button', { name: 'Save open job to library' }));
    expect(Object.keys(readJobs())).toEqual([useProject.getState().project.id]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('needs both the URL and the key', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    useSync.getState().init();
    expect(useSync.getState().status).toBe('off');
  });
});

describe('with a sync server', () => {
  it('signs in by emailed code and uploads the library and the open job', async () => {
    configure();
    const server = fakeSupabase();
    // A job already filed in this browser before sync was set up.
    useProject.getState().newProject('Old Job');
    useProject.getState().saveJob();
    useProject.getState().newProject('Open Job');

    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    expect(screen.getByTestId('sync-section').textContent).toContain('Sign in to keep your jobs in the cloud');

    await signInThroughPanel();

    expect(server.calls[0].path).toBe('/auth/v1/otp?redirect_to=http%3A%2F%2Flocalhost%3A3000%2F');
    expect([...server.rows.values()].map((r) => r.name).sort()).toEqual(['Old Job', 'Open Job']);
    expect(readLedger().pending).toEqual({});
    expect(useSync.getState().status).toBe('idle');
    expect(screen.getByTestId('sync-section').textContent).toContain('Signed in as matt@example.com');
    expect(JSON.parse(localStorage.getItem(SESSION_KEY)!).user.email).toBe('matt@example.com');
  });

  it('picks up a job saved on another device and shows it in the open panel', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();

    const uid = [...server.rows.values()][0].user_id;
    const other = JSON.parse(JSON.stringify(useProject.getState().project));
    other.id = 'from-the-shop';
    other.name = 'Shop Job';
    await server.fetch('https://db.example.test/rest/v1/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${server.issue(uid, 'matt@example.com').access_token}`, 'Content-Profile': 'cabinetry' },
      body: JSON.stringify([{ user_id: uid, id: other.id, name: other.name, client: '', data: other, updated_at: new Date().toISOString(), deleted: false }]),
    });

    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(readJobs()['from-the-shop'].data.name).toBe('Shop Job');
    expect(screen.getByText('Shop Job')).toBeTruthy();
  });

  it('replaces the open job when another device saved a newer copy of it', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();

    const open = useProject.getState().project;
    const row = [...server.rows.values()][0];
    const newer = { ...open, client: 'Changed at the shop' };
    await server.fetch('https://db.example.test/rest/v1/jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${server.issue(row.user_id, 'matt@example.com').access_token}`, 'Content-Profile': 'cabinetry' },
      body: JSON.stringify([{ ...row, synced_at: undefined, data: newer, updated_at: new Date(Date.now() + 60_000).toISOString() }]),
    });

    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useProject.getState().project.client).toBe('Changed at the shop');
  });

  it('keeps working locally while offline and says so', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();

    server.setOffline(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save open job to library' }));
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useSync.getState().status).toBe('offline');
    expect(screen.getByTestId('sync-status').textContent).toBe('Offline');
    expect(screen.getByText(/Changes stay in this browser/)).toBeTruthy();
    expect(readLedger().pending[useProject.getState().project.id]).toBeDefined();

    server.setOffline(false);
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useSync.getState().status).toBe('idle');
    expect(readLedger().pending).toEqual({});
  });

  it('refreshes an expired token without bothering anyone', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();

    server.expireAccessTokens();
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useSync.getState().status).toBe('idle');
    expect(server.calls.some((c) => c.path === '/auth/v1/token?grant_type=refresh_token')).toBe(true);
  });

  it('signs out with an explanation when the sign-in can no longer be renewed, keeping local jobs', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();

    server.revokeAll();
    await act(async () => {
      await useSync.getState().syncNow();
    });
    expect(useSync.getState().status).toBe('signedOut');
    expect(screen.getByText(/sign-in has expired/)).toBeTruthy();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(Object.keys(readJobs()).length).toBe(1);
  });

  it('resumes the session after a reload', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();
    cleanup();

    resetSyncForTests();
    useSync.getState().init({ fetch: server.fetch });
    expect(useSync.getState().status).not.toBe('signedOut');
    expect(useSync.getState().email).toBe('matt@example.com');
  });

  it('finishes a sign-in from the emailed link and clears it from the address bar', async () => {
    configure();
    const server = fakeSupabase();
    const uid = server.signUp('matt@example.com');
    const t = server.issue(uid, 'matt@example.com');
    history.replaceState(null, '', `/#access_token=${t.access_token}&expires_in=3600&refresh_token=${t.refresh_token}&type=magiclink`);

    useSync.getState().init({ fetch: server.fetch });
    expect(location.hash).toBe('');
    await waitFor(() => expect(useSync.getState().email).toBe('matt@example.com'));
  });

  it('shows a wrong code without signing in', async () => {
    configure();
    useSync.getState().init({ fetch: fakeSupabase().fetch });
    render(<JobsPanel onClose={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText('you@yourshop.com'), { target: { value: 'matt@example.com' } });
    fireEvent.click(screen.getByText('Email me a sign-in link'));
    fireEvent.change(await screen.findByPlaceholderText('123456'), { target: { value: '999999' } });
    fireEvent.click(screen.getByText('Sign in'));
    expect(await screen.findByText('Token has expired or is invalid')).toBeTruthy();
    expect(useSync.getState().status).toBe('signedOut');
  });

  it('rejects an address that is not one', async () => {
    configure();
    useSync.getState().init({ fetch: fakeSupabase().fetch });
    expect(await useSync.getState().sendLink('matt')).toBe('Enter a full email address.');
  });

  it('signing out keeps every job in this browser', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();
    fireEvent.click(screen.getByText('Sign out'));
    await waitFor(() => expect(useSync.getState().status).toBe('signedOut'));
    expect(Object.keys(readJobs()).length).toBe(1);
    expect(isSyncActive()).toBe(false);
  });

  it('never loses a save the browser refused, signed in or not', async () => {
    configure();
    const server = fakeSupabase();
    useSync.getState().init({ fetch: server.fetch });
    render(<JobsPanel onClose={() => {}} />);
    await signInThroughPanel();
    expect(writeJobs({})).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      const err = new Error('exceeded the quota');
      err.name = 'QuotaExceededError';
      throw err;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save open job to library' }));
    expect(screen.getByText(/Browser storage is full/)).toBeTruthy();
  });
});
