// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import migration from '../../../supabase/migrations/20261231000000_plans.sql?raw';
import App from '../../App';
import { EstimateView } from '../../components/EstimateView';
import { JobsPanel } from '../../components/JobsPanel';
import { PricingPage } from '../../components/PricingPage';
import { ConnectPage } from '../../components/ConnectPage';
import { readJobs } from '../../store/jobLibrary';
import { useProject } from '../../store/useProject';
import { emptyLedger, readLedger, markPending } from '../../sync/ledger';
import { syncOnce, type OutgoingJob } from '../../sync/engine';
import { MemoryStore } from '../../sync/__tests__/fakeSupabase';
import { writeJobs } from '../../store/jobLibrary';
import { resetSyncForTests, useSync } from '../../sync/useSync';
import { PLANS, planFor, plansStarted, type PlanId } from '../plans';
import { can, resetPlanForTests, usePlan } from '../usePlan';

// The 3D view needs WebGL, which the test browser has not got.
vi.mock('../../components/Scene3D', () => ({ Scene3D: () => null }));

const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();
const TOMORROW = new Date(Date.now() + 86_400_000).toISOString();
const on = (plan: PlanId, startsAt: string | null = YESTERDAY) =>
  usePlan.getState().setAccount({ plan, starts_at: startsAt, given_until: null, paid: null });

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  resetSyncForTests();
  resetPlanForTests();
  useProject.getState().newProject('Miller Kitchen');
  useProject.getState().addCabinet('base-2door');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the plans', () => {
  it('keep the same job limits in the app and the database', () => {
    const rows = [...migration.matchAll(/\('(\w+)',\s+(\d+), (\d+|null)\)/g)].map((m) => [m[1], Number(m[2]), m[3] === 'null' ? null : Number(m[3])]);
    expect(rows).toEqual(PLANS.map((p, i) => [p.id, i, p.savedJobs]));
  });

  it('each include everything the cheaper one does', () => {
    PLANS.slice(1).forEach((p, i) => {
      expect(p.features).toEqual(expect.arrayContaining(PLANS[i].features));
      expect(p.monthly).toBeGreaterThan(PLANS[i].monthly);
    });
    expect(planFor('prices').id).toBe('estimator');
    expect(planFor('cutList').id).toBe('shop');
  });

  it('count only from their start', () => {
    expect(plansStarted(null)).toBe(false);
    expect(plansStarted(TOMORROW)).toBe(false);
    expect(plansStarted(YESTERDAY)).toBe(true);
  });
});

describe('the app', () => {
  it('limits nothing while plans are off or still to come', () => {
    expect(can('cutList')).toBe(true);
    on('free', TOMORROW);
    expect(can('cutList')).toBe(true);
    render(<App />);
    expect(screen.queryByLabelText('Not in your plan')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Everything is free until/);
  });

  it('locks the pages a plan leaves out and says which plan has them', () => {
    on('free');
    render(<App />);
    expect(screen.getAllByLabelText('Not in your plan')).toHaveLength(3);
    expect(document.querySelector('.job-stats .price')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Estimate/ }));
    expect(screen.getByTestId('lock-prices').textContent).toMatch(/Estimator plan, \$29 a month/);
    fireEvent.click(screen.getByRole('button', { name: /^Cut list/ }));
    expect(screen.getByTestId('lock-cutList').textContent).toMatch(/Shop plan, \$79 a month/);
    fireEvent.click(screen.getByText('See plans'));
    expect(location.pathname).toBe('/pricing');
  });

  it('gives Estimator the price without the shopping list, and Shop everything', () => {
    on('estimator');
    render(<EstimateView />);
    expect(screen.getByText('Roll-up')).toBeTruthy();
    expect(screen.queryByText('Sheet Goods')).toBeNull();
    expect(screen.getByTestId('lock-materials')).toBeTruthy();
    cleanup();
    on('shop');
    render(<EstimateView />);
    expect(screen.getByText('Sheet Goods')).toBeTruthy();
  });

  it('keeps one job on Free, and never loses or locks the ones already saved', () => {
    const { saveJob, newJob, duplicateJob, openJob, deleteJob } = useProject.getState();
    const first = useProject.getState().project.id;
    saveJob();
    newJob('Second', '');
    const second = useProject.getState().project.id;
    saveJob();
    on('free');

    expect(newJob('Third', '')).toMatch(/keeps one saved job/);
    expect(duplicateJob(first)).toMatch(/keeps one saved job/);
    // Both old jobs still open, change and save.
    expect(openJob(first)).toBeNull();
    useProject.getState().addCabinet('base-2door');
    expect(saveJob()).toBeNull();
    expect(readJobs()[first].data.cabinets).toHaveLength(2);
    expect(openJob(second)).toBeNull();
    expect(Object.keys(readJobs())).toHaveLength(2);

    // Making room works from the job on screen too.
    deleteJob(first);
    render(<JobsPanel onClose={() => {}} />);
    fireEvent.click(screen.getByTitle('Delete'));
    fireEvent.click(screen.getByText('Really delete?'));
    expect(readJobs()).toEqual({});
    expect(useProject.getState().project.id).not.toBe(second);
    expect(newJob('Third', '')).toMatch(/keeps one saved job/); // the blank one took the place
    expect(saveJob()).toBeNull();
  });

  it('forgets the plan on sign-out but remembers it offline', () => {
    on('shop');
    expect(JSON.parse(localStorage.getItem('cabinetry.plan.v1')!)).toMatchObject({ plan: 'shop', startsAt: YESTERDAY });
    usePlan.getState().setAccount(null);
    expect(can('cutList')).toBe(false);
  });
});

describe('a cloud library with room for one', () => {
  it('sends the newest job, keeps the rest here, and sends them when there is room', async () => {
    const store = new MemoryStore();
    const base = useProject.getState().project;
    const jobs = Object.fromEntries(
      ['a', 'b', 'c'].map((id, i) => [id, { savedAt: `2026-12-0${i + 1}T00:00:00.000Z`, data: { ...base, id } }]),
    );
    writeJobs(jobs, store);
    for (const [id, j] of Object.entries(jobs)) markPending(id, 'upsert', j.savedAt, store);
    let limit = 1;
    const cloud = new Set<string>();
    const sent: string[][] = [];
    const api = {
      pull: async () => [],
      push: async (rows: OutgoingJob[]) => {
        sent.push(rows.map((r) => r.id));
        return rows
          .filter((r) => {
            if (r.deleted) return cloud.delete(r.id) || true;
            if (!cloud.has(r.id) && cloud.size >= limit) return false;
            return cloud.add(r.id);
          })
          .map((r) => r.id);
      },
    };
    expect(await syncOnce(api, 'u', store)).toMatchObject({ pushed: 1, held: 2 });
    expect([...cloud]).toEqual(['c']);
    // Not sent again and again.
    expect(await syncOnce(api, 'u', store)).toMatchObject({ pushed: 0, held: 2 });
    expect(sent).toHaveLength(1);
    // Deleting the one in the cloud lets the next one in.
    delete jobs.c;
    writeJobs(jobs, store);
    markPending('c', 'delete', '2026-12-05T00:00:00.000Z', store);
    expect(await syncOnce(api, 'u', store)).toMatchObject({ held: 1 });
    expect([...cloud]).toEqual(['b']);
    // A bigger plan lets everything in.
    limit = 10;
    expect(await syncOnce(api, 'u', store, { retryHeld: true })).toEqual({ changed: [], pushed: 1 });
    expect(readLedger(store)).toEqual(emptyLedger());
  });
});

describe('the pricing page', () => {
  const signedInWith = (reply: (path: string) => Response) => {
    useSync.setState({ status: 'idle', email: 'ed@example.com', accessToken: async () => 'tok' });
    const calls: { path: string; body: unknown; auth: string | null }[] = [];
    vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
      calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init.headers).get('Authorization') });
      return reply(path);
    });
    return calls;
  };

  it('shows no plans or prices until plans have a start date', () => {
    usePlan.setState({ startsAt: null, checkout: true });
    for (const status of ['signedOut', 'idle'] as const) {
      useSync.setState({ status, email: status === 'idle' ? 'ed@example.com' : null });
      render(<PricingPage />);
      expect(document.body.textContent).toMatch(/Everything is free to use today/);
      expect(document.body.textContent).not.toMatch(/\$|Estimator|Shop/);
      cleanup();
    }
  });

  it('shows every price, and no way to pay until checkout is open', () => {
    usePlan.setState({ startsAt: TOMORROW });
    useSync.setState({ status: 'signedOut' });
    render(<PricingPage />);
    expect(screen.getByText('$29')).toBeTruthy();
    expect(screen.getByText('$79')).toBeTruthy();
    for (const b of screen.getAllByText('Checkout opens soon')) expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).toMatch(/renew every month until you cancel/);
  });

  it('asks a visitor to sign in first, and shows a problem in plain words', async () => {
    usePlan.setState({ startsAt: YESTERDAY, checkout: true });
    useSync.setState({ status: 'signedOut' });
    render(<PricingPage />);
    fireEvent.click(screen.getByText('Choose Shop'));
    expect(screen.getByTestId('sync-section')).toBeTruthy();
    cleanup();

    const calls = signedInWith(() => new Response(JSON.stringify({ error: 'The payment page could not be opened.' }), { status: 502 }));
    render(<PricingPage />);
    fireEvent.click(screen.getByText('Choose Shop'));
    await waitFor(() => expect(screen.getByText('The payment page could not be opened.')).toBeTruthy());
    expect(calls).toEqual([{ path: '/api/checkout', body: { plan: 'shop' }, auth: 'Bearer tok' }]);
  });

  it('marks the plan someone has and offers the switch and billing', () => {
    useSync.setState({ status: 'idle', email: 'ed@example.com' });
    usePlan.setState({ startsAt: YESTERDAY, checkout: true });
    usePlan.getState().setAccount({
      plan: 'estimator', starts_at: YESTERDAY, given_until: null,
      paid: { plan: 'estimator', status: 'active', current_period_end: TOMORROW, cancel_at_period_end: true },
    });
    render(<PricingPage />);
    expect(screen.getByRole('region', { name: 'Estimator plan' }).textContent).toContain('Your plan');
    expect(screen.getByText('Switch to Shop')).toBeTruthy();
    expect(screen.getByText('Manage billing')).toBeTruthy();
    expect(document.body.textContent).toMatch(/cancelled and runs until/);
  });
});

describe('the Connect page', () => {
  const request = { handle: 'h1', clientName: 'Claude', clientDomain: 'claude.ai', redirectHost: 'claude.ai', local: false };

  it('signs in first, then sends the answer', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    const calls: unknown[] = [];
    vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
      if (path === '/api/connect') {
        calls.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ error: 'This page has expired.' }), { status: 400 });
      }
      return new Response('{}', { status: 404 });
    });
    render(<ConnectPage request={request} />);
    expect(screen.queryByText('Allow')).toBeNull();
    expect(screen.getByPlaceholderText('you@yourshop.com')).toBeTruthy();
    useSync.setState({ status: 'idle', email: 'ed@example.com', accessToken: async () => 'tok' });
    fireEvent.click(await screen.findByText('Allow'));
    await waitFor(() => expect(screen.getByText('This page has expired.')).toBeTruthy());
    expect(calls).toEqual([{ handle: 'h1', allow: true }]);
  });

  it('warns about a program on this computer and an app nobody vouches for', () => {
    useSync.setState({ status: 'idle', email: 'ed@example.com' });
    render(<ConnectPage request={{ ...request, clientDomain: undefined, redirectHost: 'localhost', local: true }} />);
    expect(document.body.textContent).toMatch(/can’t confirm who runs it/);
    expect(document.body.textContent).toMatch(/a program on your computer/);
  });
});
