import { useEffect, useState } from 'react';
import { planById } from '../plans/plans';
import { usePlan } from '../plans/usePlan';
import { disconnect, listConnections, type Connection } from '../plans/api';
import { useProject } from '../store/useProject';
import { useSync } from '../sync/useSync';

/**
 * Under the sync status in the account menu: the plan, any jobs it left out
 * of the cloud, and the apps that can use this account.
 */
export function PlanSection({ onLeave }: { onLeave: () => void }) {
  const signedIn = useSync((s) => s.status !== 'off' && s.status !== 'signedOut' && !!s.email);
  const { startsAt, plan, heldJobs } = usePlan();
  const [apps, setApps] = useState<Connection[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    listConnections()
      .then((c) => live && setApps(c))
      .catch(() => {
        /* the list is a convenience; say nothing when it can't load */
      });
    return () => {
      live = false;
    };
  }, [signedIn]);

  if (!signedIn || (!startsAt && apps.length === 0)) return null;

  return (
    <div className="card plan-section" data-testid="plan-section">
      {startsAt && (
        <div className="between">
          <span>
            Plan: <strong>{planById(plan).name}</strong>
          </span>
          <button
            className="sm"
            onClick={() => {
              useProject.getState().setView('pricing');
              onLeave();
            }}
          >
            Plans and billing
          </button>
        </div>
      )}
      {heldJobs > 0 && (
        <div className="alert warn" style={{ marginTop: 8 }}>
          {heldJobs === 1 ? '1 job is' : `${heldJobs} jobs are`} only in this browser, because the {planById(plan).name} plan’s cloud
          library is full.
        </div>
      )}
      {apps.length > 0 && (
        <>
          <div className="section-title">Connected apps</div>
          {apps.map((a) => (
            <div className="between" key={a.id}>
              <span>
                {a.app} <span className="dim-text">since {new Date(a.since).toLocaleDateString()}</span>
              </span>
              <button
                className="sm ghost"
                aria-label={`Disconnect ${a.app}`}
                onClick={() => {
                  setError(null);
                  disconnect(a.id)
                    .then(() => setApps((list) => list.filter((x) => x.id !== a.id)))
                    .catch((e: Error) => setError(e.message));
                }}
              >
                Disconnect
              </button>
            </div>
          ))}
        </>
      )}
      {error && <div className="alert bad">{error}</div>}
    </div>
  );
}
