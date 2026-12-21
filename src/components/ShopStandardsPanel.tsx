import { useState } from 'react';
import { standardsDiffer, standardsFrom } from '../domain/shopStandards';
import { useShopStandards } from '../store/shopStandards';
import { useProject } from '../store/useProject';
import { useSync } from '../sync/useSync';

/** What the standards carry, in the words of the Settings sections. */
const COVERS = [
  'Construction and joinery',
  'Default materials for new cabinets',
  'Materials and prices',
  'Hardware',
  'Finishes',
  'Labor and rates',
  'Crown and light rail',
];

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * Save the open job's settings as the shop's standards, so every new job
 * starts from them, and put them back into a job that has drifted.
 */
export function ShopStandardsPanel() {
  const project = useProject((s) => s.project);
  const applyShopStandards = useProject((s) => s.applyShopStandards);
  const record = useShopStandards((s) => s.record);
  const cloud = useShopStandards((s) => s.cloud);
  const saveStandards = useShopStandards((s) => s.set);
  const syncStatus = useSync((s) => s.status);
  const email = useSync((s) => s.email);
  const [armed, setArmed] = useState<null | 'save' | 'apply' | 'clear'>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const std = record?.data ?? null;
  const differs = std ? standardsDiffer(project, std) : false;

  const cloudLine = (() => {
    if (!std) return null;
    if (cloud === 'synced') return `Kept with your account${email ? ` (${email})` : ''}, so they follow you to any device.`;
    if (cloud === 'missing')
      return 'Saved in this browser only. Your sync server needs one setup step before it can keep them with your account.';
    if (syncStatus === 'off') return 'Saved in this browser only.';
    if (syncStatus === 'signedOut') return 'Saved in this browser only. Sign in to keep them with your account.';
    if (syncStatus === 'offline' || syncStatus === 'error') return 'Saved in this browser. They go to your account once sync is working again.';
    return 'Saving to your account…';
  })();

  const save = () => {
    const failed = saveStandards(standardsFrom(project));
    setArmed(null);
    setError(failed);
    setDone(failed ? null : 'Saved. New jobs start from these settings now.');
  };
  const apply = () => {
    applyShopStandards();
    setArmed(null);
    setDone('Your standards are in this job now.');
  };
  const clear = () => {
    const failed = saveStandards(null);
    setArmed(null);
    setError(failed);
    setDone(failed ? null : 'Cleared. New jobs start from the built-in defaults.');
  };

  return (
    <div className="card" style={{ maxWidth: 640 }} data-testid="shop-standards">
      <h4>Shop Standards</h4>
      <div className="field-hint" style={{ marginBottom: 10 }}>
        Save how you build and price as your shop standards, and every new job starts from them. Settings here
        still change only the open job until you save them.
      </div>

      <div className="section-title">What they include</div>
      <ul className="standards-list">
        {COVERS.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="field-hint">The room, the cabinets and the render colours stay with each job.</div>

      <div className="section-title">Your standards</div>
      {std && record ? (
        <>
          <div data-testid="standards-status">Saved {when(record.savedAt)}.</div>
          {cloudLine && <div className="field-hint">{cloudLine}</div>}
          <div className="field-hint" data-testid="standards-match">
            {differs ? 'This job’s settings differ from your standards.' : 'This job matches your standards.'}
          </div>
        </>
      ) : (
        <div data-testid="standards-status">
          None saved yet. New jobs start from the built-in defaults.
        </div>
      )}

      {armed === null && (
        <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
          <button className="primary" onClick={() => (std ? setArmed('save') : save())}>
            Save this job’s settings as my standards
          </button>
          {std && (
            <button onClick={() => setArmed('apply')} disabled={!differs}>
              Apply my standards to this job
            </button>
          )}
          {std && (
            <button className="danger" onClick={() => setArmed('clear')}>
              Clear my standards
            </button>
          )}
        </div>
      )}
      {armed === 'save' && (
        <div className="alert warn" style={{ marginTop: 12 }}>
          This replaces your saved standards with this job’s settings. Jobs you already have stay as they are.
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" onClick={save}>Yes, replace my standards</button>
            <button onClick={() => setArmed(null)}>Cancel</button>
          </div>
        </div>
      )}
      {armed === 'apply' && (
        <div className="alert warn" style={{ marginTop: 12 }}>
          This job’s construction, materials, prices and rates change to your standards. Cabinets that set their own
          joinery keep it, and price list items only this job has are kept.
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" onClick={apply}>Yes, apply them</button>
            <button onClick={() => setArmed(null)}>Cancel</button>
          </div>
        </div>
      )}
      {armed === 'clear' && (
        <div className="alert warn" style={{ marginTop: 12 }}>
          New jobs go back to the built-in defaults. Jobs you already have stay as they are.
          <div className="row" style={{ marginTop: 8 }}>
            <button className="danger" onClick={clear}>Yes, clear them</button>
            <button onClick={() => setArmed(null)}>Cancel</button>
          </div>
        </div>
      )}
      {error && <div className="alert bad" style={{ marginTop: 12 }}>{error}</div>}
      {done && !error && armed === null && (
        <div className="alert info" style={{ marginTop: 12 }} role="status">
          {done}
        </div>
      )}
    </div>
  );
}
