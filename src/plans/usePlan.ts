import { create } from 'zustand';
import { planById, planHas, plansStarted, type Feature, type PlanId, type PlanStatus } from './plans';

/**
 * Which plan this visitor is on and what that unlocks in the app.
 *
 * Until plans are switched on (and in any copy of the app with no sync
 * server), nothing is limited. The answer is kept in this browser so a page
 * opened offline behaves the same as the last time.
 *
 * What this can and can't do: the cut list and prices are worked out in the
 * browser, so hiding a page keeps honest people on the right plan but is not
 * a lock. The limits that really hold are on the server: jobs kept in the
 * cloud (the plans migration) and the Claude connector (src/worker).
 */

const KEY = 'cabinetry.plan.v1';

interface PlanState {
  /** When plans start to count; null while they are switched off. */
  startsAt: string | null;
  plan: PlanId;
  paid: PlanStatus['paid'];
  givenUntil: string | null;
  /** True when this site can take a payment. */
  checkout: boolean;
  /** Jobs the cloud didn't take because the plan is full. */
  heldJobs: number;
  setSite: (s: { startsAt: string | null; checkout: boolean }) => void;
  setAccount: (s: PlanStatus | null) => void;
  setHeldJobs: (n: number) => void;
}

type Kept = Pick<PlanState, 'startsAt' | 'plan' | 'paid' | 'givenUntil'>;
const OFF: Kept = { startsAt: null, plan: 'free', paid: null, givenUntil: null };

function load(): Kept {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    if (!raw) return OFF;
    return {
      startsAt: typeof raw.startsAt === 'string' ? raw.startsAt : null,
      plan: planById(raw.plan).id,
      paid: raw.paid ?? null,
      givenUntil: raw.givenUntil ?? null,
    };
  } catch {
    return OFF;
  }
}

function keep(s: Kept) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ startsAt: s.startsAt, plan: s.plan, paid: s.paid, givenUntil: s.givenUntil }));
  } catch {
    /* it is asked for again next time */
  }
}

export const usePlan = create<PlanState>()((set, get) => ({
  ...OFF,
  checkout: false,
  heldJobs: 0,
  setSite: ({ startsAt, checkout }) => {
    set({ startsAt, checkout });
    keep(get());
  },
  setAccount: (s) => {
    if (s) set({ plan: planById(s.plan).id, startsAt: s.starts_at, paid: s.paid, givenUntil: s.given_until });
    else set({ plan: 'free', paid: null, givenUntil: null, heldJobs: 0 });
    keep(get());
  },
  setHeldJobs: (heldJobs) => set({ heldJobs }),
}));

/** Start from what this browser last knew. Called once sync is configured. */
export const restorePlan = () => usePlan.setState(load());

/** Everything unlocked, as in a copy of the app with no server. Tests only. */
export function resetPlanForTests() {
  usePlan.setState({ ...OFF, checkout: false, heldJobs: 0 });
}

const allowed = (s: PlanState, f: Feature) => !plansStarted(s.startsAt) || planHas(s.plan, f);

/** True when the current plan includes this part of the app. */
export const useCan = (f: Feature) => usePlan((s) => allowed(s, f));
export const can = (f: Feature) => allowed(usePlan.getState(), f);

/** Jobs the current plan can keep, or null for no limit. */
export function savedJobLimit(): number | null {
  const s = usePlan.getState();
  return plansStarted(s.startsAt) ? planById(s.plan).savedJobs : null;
}

/** Why another job can't be saved, or null when it can. */
export function jobLimitMessage(jobs: Record<string, unknown>, id?: string): string | null {
  const limit = savedJobLimit();
  if (limit === null || (id !== undefined && jobs[id])) return null;
  if (Object.keys(jobs).length < limit) return null;
  const name = planById(usePlan.getState().plan).name;
  return (
    `The ${name} plan keeps ${limit === 1 ? 'one saved job' : `${limit} saved jobs`}. ` +
    'Export or delete a job to make room, or pick a bigger plan.'
  );
}
