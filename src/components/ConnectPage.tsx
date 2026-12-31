import { useEffect, useState } from 'react';
import { CONNECT_DATA_ID, type ConnectRequest } from '../connectRequest';
import { SITE_NAME } from '../site';
import { planFor, planHas, plansStarted } from '../plans/plans';
import { answerConnect, loadSitePlans } from '../plans/api';
import { usePlan } from '../plans/usePlan';
import { SESSION_KEY } from '../sync/session';
import { useSync } from '../sync/useSync';
import { SyncSection } from './SyncSection';

/** The request in the page, or null on every other page. */
export function readConnectRequest(): ConnectRequest | null {
  try {
    const r = JSON.parse(document.getElementById(CONNECT_DATA_ID)?.textContent ?? 'null') as ConnectRequest | null;
    return r && typeof r.handle === 'string' ? r : null;
  } catch {
    return null;
  }
}

/** Sign in, then say yes or no to an app (Claude) using this account. */
export function ConnectPage({ request }: { request: ConnectRequest }) {
  const status = useSync((s) => s.status);
  const email = useSync((s) => s.email);
  const { plan, startsAt } = usePlan();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => useSync.getState().init(), []);
  useEffect(() => void loadSitePlans(), []);

  const signedIn = status !== 'off' && status !== 'signedOut' && !!email;

  // The link in the sign-in email opens in a tab of its own. Once that tab is
  // signed in, so is this browser: start again here with that sign-in.
  useEffect(() => {
    if (signedIn) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_KEY && e.newValue) location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [signedIn]);

  const answer = async (allow: boolean) => {
    setBusy(true);
    setError(null);
    try {
      location.assign(await answerConnect(request.handle, allow));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const who = request.clientDomain ?? request.clientName;
  const included = !plansStarted(startsAt) || planHas(plan, 'connector');

  return (
    <main className="connect-page">
      <div className="card connect-card">
        <h2>
          Let {who} use your {SITE_NAME} account?
        </h2>
        <p className="muted">
          {request.clientDomain ? (
            <>
              {request.clientName} is run from <strong>{request.clientDomain}</strong>.
            </>
          ) : (
            <>This app calls itself {request.clientName}. {SITE_NAME} can’t confirm who runs it.</>
          )}{' '}
          Access is sent to <strong>{request.redirectHost}</strong>.
        </p>
        <ul>
          <li>It can lay out runs of cabinets and work out what your plan includes.</li>
          <li>It can see which plan you are on.</li>
          <li>It can’t open or change your saved jobs.</li>
        </ul>
        {request.local && (
          <div className="alert warn">
            This sends access to a program on your computer. Go on only if you just started this from an app you trust.
          </div>
        )}
        {status === 'off' ? (
          <div className="alert bad">Sign-in is not set up for this copy of {SITE_NAME}.</div>
        ) : signedIn ? (
          <>
            {!included && (
              <div className="alert info">
                Your plan doesn’t include the connector yet. You can connect now, and it starts working on the{' '}
                {planFor('connector').name} plan.
              </div>
            )}
            <p>
              Signed in as <strong>{email}</strong>
            </p>
            <div className="row connect-actions">
              <button className="primary" disabled={busy} onClick={() => void answer(true)}>
                Allow
              </button>
              <button disabled={busy} onClick={() => void answer(false)}>
                Don’t allow
              </button>
              <button className="ghost" disabled={busy} onClick={() => void useSync.getState().signOut()}>
                Use another account
              </button>
            </div>
          </>
        ) : (
          <SyncSection />
        )}
        {error && <div className="alert bad">{error}</div>}
      </div>
    </main>
  );
}
