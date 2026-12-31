import type { ReactNode } from 'react';
import { useProject } from '../store/useProject';
import { planFor, type Feature } from '../plans/plans';
import { useCan, usePlan } from '../plans/usePlan';

const WHAT: Record<Feature, { title: string; text: string }> = {
  prices: {
    title: 'Estimates',
    text: 'Price the job from the cabinets you drew: material, labor, overhead and margin, and a client quote to print.',
  },
  connector: { title: 'Claude connector', text: 'Lay out and price a run by asking Claude.' },
  cutList: {
    title: 'Cut list',
    text: 'Every part of this job by material, with finished sizes, grain and edge banding, on screen and as CSV.',
  },
  sheetLayouts: {
    title: 'Cut diagrams',
    text: 'Every part laid out on full sheets with the yield of each one, and DXF files for a CNC.',
  },
  materials: {
    title: 'Material and hardware list',
    text: 'Sheets, board feet, banding and hardware, item by item, to buy from.',
  },
};

/** Shows the children when the plan includes `feature`, and what they'd get otherwise. */
export function PlanLock({ feature, compact = false, children }: { feature: Feature; compact?: boolean; children: ReactNode }) {
  const allowed = useCan(feature);
  if (allowed) return <>{children}</>;
  const { title, text } = WHAT[feature];
  const plan = planFor(feature);
  return (
    <div className={compact ? 'card plan-lock compact' : 'card plan-lock'} data-testid={`lock-${feature}`}>
      {compact ? <h4>{title}</h4> : <h2>{title}</h2>}
      <p className="muted">{text}</p>
      <p>
        Included in the <strong>{plan.name}</strong> plan, ${plan.monthly} a month.
      </p>
      <button className="primary" onClick={() => useProject.getState().setView('pricing')}>
        See plans
      </button>
    </div>
  );
}

/** Tells people ahead of time that plans are coming. Nothing once they have started. */
export function PlansNotice() {
  const startsAt = usePlan((s) => s.startsAt);
  const setView = useProject((s) => s.setView);
  if (!startsAt || Date.parse(startsAt) <= Date.now()) return null;
  const day = new Date(startsAt).toLocaleDateString([], { month: 'long', day: 'numeric' });
  return (
    <div className="plans-notice" role="status">
      Everything is free until {day}, when plans start. Your saved jobs stay yours.{' '}
      <button className="link-button" onClick={() => setView('pricing')}>
        See plans
      </button>
    </div>
  );
}
