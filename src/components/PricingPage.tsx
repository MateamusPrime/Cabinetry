import { useEffect, useState } from 'react';
import { PLANS, planById, planRank, plansStarted, type Plan } from '../plans/plans';
import { usePlan } from '../plans/usePlan';
import { billingPage, startCheckout } from '../plans/api';
import { useSync } from '../sync/useSync';
import { SyncSection } from './SyncSection';

const day = (iso: string) => new Date(iso).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });

/** Back from checkout: the payment can take a few seconds to reach the account. */
const CHECKS_AFTER_CHECKOUT = 15;

/** The plans side by side, with the visitor's own one marked and the way to change it. */
export function PricingPage() {
  const { startsAt, plan, paid, givenUntil, checkout } = usePlan();
  const signedIn = useSync((s) => s.status !== 'off' && s.status !== 'signedOut');
  const syncOff = useSync((s) => s.status === 'off');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signInFor, setSignInFor] = useState<Plan | null>(null);
  const [back, setBack] = useState<'done' | null>(() =>
    new URLSearchParams(location.search).get('checkout') === 'done' ? 'done' : null,
  );
  const started = plansStarted(startsAt);
  const mine = signedIn ? plan : 'free';

  useEffect(() => {
    if (location.search) history.replaceState(history.state, '', location.pathname);
  }, []);

  // Keep asking for the new plan for half a minute after paying.
  useEffect(() => {
    if (back !== 'done' || !signedIn || paid) return;
    let left = CHECKS_AFTER_CHECKOUT;
    const t = setInterval(() => {
      left -= 1;
      void useSync.getState().refreshPlan();
      if (left <= 0) clearInterval(t);
    }, 2000);
    return () => clearInterval(t);
  }, [back, signedIn, paid]);

  const go = async (key: string, address: () => Promise<string>) => {
    setBusy(key);
    setError(null);
    try {
      location.assign(await address());
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const action = (p: Plan) => {
    if (syncOff) return null;
    if (p.id === mine) return <span className="chip">{signedIn ? 'Your plan' : 'No sign-in needed'}</span>;
    if (p.monthly === 0) return null;
    // Given by hand, or already on more than this: nothing to buy here.
    if (planRank(p.id) < planRank(mine) && !paid) return null;
    if (!checkout) return <button disabled>Checkout opens soon</button>;
    return (
      <button
        className="primary"
        disabled={busy !== null}
        onClick={() => {
          if (!signedIn) return setSignInFor(p);
          setBack(null);
          void go(p.id, () => startCheckout(p.id));
        }}
      >
        {busy === p.id ? 'Opening…' : paid ? `Switch to ${p.name}` : `Choose ${p.name}`}
      </button>
    );
  };

  // Until plans have a start date the prices aren't settled, so none are shown.
  if (!startsAt && !paid) {
    return (
      <div className="pricing">
        <h2>Plans</h2>
        <p className="muted">Everything is free to use today. There are no paid plans yet.</p>
      </div>
    );
  }

  return (
    <div className="pricing">
      <div className="page-head">
        <div>
          <h2>Plans</h2>
          <div className="field-hint">
            {started
              ? 'Monthly, in US dollars.'
              : startsAt
                ? `Everything is free until ${day(startsAt)}.`
                : 'Everything is free to use today.'}
          </div>
        </div>
        {signedIn && paid && (
          <div className="page-tools">
            <button className="sm" disabled={busy !== null} onClick={() => void go('billing', billingPage)}>
              Manage billing
            </button>
          </div>
        )}
      </div>

      {error && <div className="alert bad">{error}</div>}
      {back === 'done' && (
        <div className="alert info" role="status">
          {paid ? `Thank you. You are on the ${planById(paid.plan).name} plan.` : 'Thank you. Your plan switches on here in a few seconds.'}
        </div>
      )}
      {signedIn && paid?.status === 'past_due' && (
        <div className="alert warn">The last payment didn’t go through. Check your card under Manage billing to keep the plan.</div>
      )}
      {signedIn && paid?.cancel_at_period_end && paid.current_period_end && (
        <div className="alert info">Your plan is cancelled and runs until {day(paid.current_period_end)}.</div>
      )}
      {signedIn && !paid && givenUntil && plan !== 'free' && (
        <div className="alert info">
          You have the {planById(plan).name} plan at no charge until {day(givenUntil)}.
        </div>
      )}

      {signInFor && !signedIn && (
        <div className="pricing-sign-in">
          <p>
            Sign in to choose {signInFor.name}. A plan belongs to your account, so it works on every device.
          </p>
          <SyncSection />
        </div>
      )}

      <div className="plan-cards">
        {PLANS.map((p) => (
          <section key={p.id} className={`card plan-card${p.id === mine ? ' mine' : ''}`} aria-label={`${p.name} plan`}>
            <h3>{p.name}</h3>
            <div className="plan-price">
              <b>${p.monthly}</b>
              {p.monthly > 0 && <span> a month</span>}
            </div>
            <p className="muted">{p.who}</p>
            <ul>
              {p.includes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="plan-action">{action(p)}</div>
          </section>
        ))}
      </div>

      <p className="field-hint">
        Paid plans renew every month until you cancel. Cancel any time under Manage billing, and the plan runs to the end
        of the month you paid for. If you go back to Free, the jobs you already saved stay and you can still open and edit
        them. Prices worked out by Cabinetry are estimates, not quotes.
      </p>
    </div>
  );
}
