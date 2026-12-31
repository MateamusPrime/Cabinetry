import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  useProject,
  useSelectedAppliance,
  useSelectedBarTop,
  useSelectedCabinet,
  useSelectedWindow,
  type ViewMode,
} from './store/useProject';
import { ApplianceEditor } from './components/ApplianceEditor';
import { BarTopEditor } from './components/BarTopEditor';
import { WindowEditor } from './components/WindowEditor';
import { CABINET_PRESETS, VIEW_PRESETS } from './domain/defaults';
import { PlanView } from './components/Elevation';
import { CabinetEditor } from './components/CabinetEditor';
import { CutListView } from './components/CutListView';
import { NestingView } from './components/NestingView';
import { EstimateView } from './components/EstimateView';
import { SettingsView } from './components/SettingsView';
import { JobsPanel } from './components/JobsPanel';
import { APPLIANCE_PRESETS } from './domain/defaults';
import { computeEstimate, linearFeet } from './domain/estimate';
import { findCollisions, layoutWarnings, runStatus } from './domain/geometry';
import { formatFrac, money } from './domain/units';
import { Field } from './components/Inputs';
import { RunStatusBar } from './components/RunStatusBar';
import { AccountMenu } from './components/AccountMenu';
import { useSync } from './sync/useSync';
import { ThemeToggle } from './components/ThemeToggle';
import { UndoRedo } from './components/UndoRedo';
import { AddPlacementPicker, presetFitsPlacement } from './components/RunTools';
import { MyCabinetsSection } from './components/MyCabinets';
import { DesignerPage } from './components/designer/DesignerPage';
import { startRouteSync, useRoute } from './store/route';
import { PlanLock, PlansNotice } from './components/PlanLock';
import { PricingPage } from './components/PricingPage';
import { useCan } from './plans/usePlan';
import { loadSitePlans } from './plans/api';
import { syncConfig } from './sync/config';
import type { Feature } from './plans/plans';
import { SITE_NAME } from './site';

// Three.js is roughly three quarters of the bundle. Splitting it out keeps
// the cut list and estimate views loading without the 3D engine.
const Scene3D = lazy(() => import('./components/Scene3D').then((m) => ({ default: m.Scene3D })));

const TABS: { id: ViewMode; label: string; needs?: Feature }[] = [
  { id: 'design', label: '3D Design' },
  { id: 'cutlist', label: 'Cut list', needs: 'cutList' },
  { id: 'nesting', label: 'Cut diagrams', needs: 'sheetLayouts' },
  { id: 'estimate', label: 'Estimate', needs: 'prices' },
  { id: 'settings', label: 'Settings' },
];

export default function App() {
  const project = useProject((s) => s.project);
  const view = useProject((s) => s.view);
  const setView = useProject((s) => s.setView);
  const select = useProject((s) => s.select);
  const selected = useSelectedCabinet();
  const selectedAppliance = useSelectedAppliance();
  const selectedBarTop = useSelectedBarTop();
  const selectedWindow = useSelectedWindow();
  // Where the Jobs page goes back to: the page you opened it from.
  const [backTo, setBackTo] = useState<ViewMode>('design');
  useEffect(() => {
    if (view !== 'jobs') setBackTo(view);
  }, [view]);

  // Cloud sync, when this build has a server configured. A no-op otherwise.
  useEffect(() => useSync.getState().init(), []);
  // Whether plans are switched on, for visitors who are not signed in too.
  useEffect(() => {
    if (syncConfig()) void loadSitePlans();
  }, []);
  const showPrices = useCan('prices');
  // After sync, which may tidy a sign-in link out of the address first.
  useEffect(() => startRouteSync(), []);

  const est = useMemo(() => {
    try {
      return computeEstimate(project);
    } catch {
      return null;
    }
  }, [project]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark />
          <span className="brand-name">{SITE_NAME}</span>
        </div>
        <div className="job">
          <span className="job-name" title={project.name}>{project.name}</span>
          <button
            className={`sm${view === 'jobs' ? ' active' : ''}`}
            aria-current={view === 'jobs' ? 'page' : undefined}
            onClick={() => setView('jobs')}
          >
            Jobs
          </button>
          <UndoRedo />
        </div>
        <nav className="tabs" aria-label="Views">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab${view === t.id ? ' active' : ''}`}
              aria-current={view === t.id ? 'page' : undefined}
              onClick={() => setView(t.id)}
            >
              {t.label}
              {t.needs && <TabLock feature={t.needs} />}
            </button>
          ))}
        </nav>
        {est && project.cabinets.length > 0 && (
          <div className="job-stats">
            <span>
              <b>{project.cabinets.filter((c) => !c.excluded).length}</b> cabinets
            </span>
            <span>
              <b>{(linearFeet(project.cabinets).base + linearFeet(project.cabinets).wall + linearFeet(project.cabinets).tall).toFixed(1)}</b> lin ft
            </span>
            {showPrices && <span className="price">{money(est.clientTotal)}</span>}
          </div>
        )}
        <div className="theme-toggle">
          <ThemeToggle />
        </div>
        <AccountMenu />
      </header>
      <PlansNotice />

      <div className="body">
        {view === 'design' && <LeftPanel />}

        {view === 'design' ? (
          <DesignViewport />
        ) : view === 'designer' ? (
          <DesignerPage />
        ) : (
          <div className="main pad">
            {view === 'cutlist' && (
              <PlanLock feature="cutList">
                <CutListView />
              </PlanLock>
            )}
            {view === 'nesting' && (
              <PlanLock feature="sheetLayouts">
                <NestingView />
              </PlanLock>
            )}
            {view === 'estimate' && (
              <PlanLock feature="prices">
                <EstimateView />
              </PlanLock>
            )}
            {view === 'pricing' && <PricingPage />}
            {view === 'settings' && <SettingsView />}
            {view === 'jobs' && (
              <JobsPanel
                onClose={() => {
                  // Opening or starting a job already moved to 3D Design.
                  if (useProject.getState().view === 'jobs') setView(backTo);
                }}
              />
            )}
          </div>
        )}

        {view === 'design' && (
          <div className="panel right">
            {selected ? (
              <CabinetEditor cabinet={selected} project={project} />
            ) : selectedAppliance ? (
              <ApplianceEditor appliance={selectedAppliance} project={project} />
            ) : selectedBarTop ? (
              <BarTopEditor bar={selectedBarTop} project={project} />
            ) : selectedWindow ? (
              <WindowEditor window={selectedWindow} project={project} />
            ) : (
              <ProjectOverview onPick={select} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** A small padlock on a page the current plan doesn't include. */
function TabLock({ feature }: { feature: Feature }) {
  if (useCan(feature)) return null;
  return (
    <svg className="tab-lock" viewBox="0 0 12 14" role="img" aria-label="Not in your plan">
      <rect x="1" y="6" width="10" height="7.5" rx="1.5" fill="currentColor" />
      <path d="M3.5 6V4a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function LeftPanel() {
  const project = useProject((s) => s.project);
  const addAtPlacement = useProject((s) => s.addAtPlacement);
  const addPlacement = useProject((s) => s.addPlacement);
  const select = useProject((s) => s.select);
  const selectedId = useProject((s) => s.selectedCabinetId);
  const autoArrange = useProject((s) => s.autoArrange);
  const addAppliance = useProject((s) => s.addAppliance);
  const selectAppliance = useProject((s) => s.selectAppliance);
  const selectedApplianceId = useProject((s) => s.selectedApplianceId);
  const addBarTop = useProject((s) => s.addBarTop);
  const selectBarTop = useProject((s) => s.selectBarTop);
  const selectedBarTopId = useProject((s) => s.selectedBarTopId);
  const addWindow = useProject((s) => s.addWindow);
  const selectWindow = useProject((s) => s.selectWindow);
  const selectedWindowId = useProject((s) => s.selectedWindowId);
  const reorderCabinet = useProject((s) => s.reorderCabinet);
  const alignWallTops = useProject((s) => s.alignWallTops);
  const activeWallId = useProject((s) => s.activeWallId);
  const setActiveWall = useProject((s) => s.setActiveWall);
  const selectedCabinet = project.cabinets.find((c) => c.id === selectedId) ?? null;
  const [filter, setFilter] = useState<'all' | 'base' | 'wall' | 'tall' | 'vanity'>('all');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const presets = CABINET_PRESETS.filter((p) => filter === 'all' || p.type === filter);

  return (
    <div className="panel left">
      <div className="section-title">Wall</div>
      <Field label="New cabinets go on" hint="Each wall keeps its own run, so L and U shaped kitchens work.">
        <select value={activeWallId ?? project.room.walls[0]?.id ?? ''} onChange={(e) => setActiveWall(e.target.value)}>
          {project.room.walls.map((w, i) => {
            /*
             * The same figure the run panel shows. Summing cabinet widths here
             * ignored every appliance and every corner cabinet reaching in from
             * the next wall, so this read wildly free on a wall that was full.
             */
            const status = runStatus(project, w.id, false);
            return (
              <option key={w.id} value={w.id}>
                Wall {i + 1} — {formatFrac(status.wallLength)}" ({formatFrac(status.remaining)}" free)
              </option>
            );
          })}
        </select>
      </Field>
      {project.room.walls.length < 2 && (
        <div className="field-hint">
          Only one wall. Add more under Settings → Room, or pick an L / U shape there.
        </div>
      )}

      <RunStatusBar wallId={activeWallId ?? project.room.walls[0]?.id ?? ''} />

      <div className="section-title">Add a Cabinet</div>
      <div className="segmented full" role="group" aria-label="Cabinet type" style={{ marginBottom: 8 }}>
        {(['all', 'base', 'wall', 'tall', 'vanity'] as const).map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      <AddPlacementPicker />
      <MyCabinetsSection
        filter={filter}
        canAdd={(key) => presetFitsPlacement(key, addPlacement, selectedCabinet)}
        onAdd={addAtPlacement}
      />
      <div className="preset-list">
        {presets.map((p) => (
          <button
            key={p.key}
            className="preset-btn"
            disabled={!presetFitsPlacement(p.key, addPlacement, selectedCabinet)}
            title={
              presetFitsPlacement(p.key, addPlacement, selectedCabinet)
                ? undefined
                : `Pick a ${selectedCabinet?.type === 'wall' ? 'wall' : 'base, tall or vanity'} cabinet to go in this run`
            }
            onClick={() => addAtPlacement(p.key)}
          >
            {p.label}
            <small>{p.description}</small>
          </button>
        ))}
      </div>

      <div className="section-title">Add an Appliance</div>
      <div className="field-hint" style={{ marginBottom: 6 }}>
        {selectedCabinet ? (
          <>
            Lines up with <strong>{selectedCabinet.name}</strong>
            {selectedCabinet.type === 'wall'
              ? ' — a hood or microwave hangs underneath it, anything else drops to the floor in that bay.'
              : ' — in the same bay.'}
          </>
        ) : (
          'Select a cabinet first and the appliance lines up with it. Otherwise it lands at the end of the base run.'
        )}
      </div>
      <div className="field-hint" style={{ marginBottom: 6 }}>
        Nominal sizes — check the model's spec sheet before you cut the opening.
      </div>
      <select
        value=""
        onChange={(e) => {
          if (e.target.value) addAppliance(e.target.value);
          e.target.value = '';
        }}
      >
        <option value="">Choose an appliance…</option>
        {APPLIANCE_PRESETS.map((a) => (
          <option key={a.key} value={a.key}>
            {a.label}
            {a.panelReady ? ' — panel ready' : ''}
          </option>
        ))}
      </select>

      {project.appliances.length > 0 && (
        <>
          <div className="section-title">Appliances ({project.appliances.length})</div>
          <div className="list">
            {project.appliances.map((a) => (
              <button
                key={a.id}
                className={`list-item${a.id === selectedApplianceId ? ' active' : ''}`}
                onClick={() => selectAppliance(a.id)}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {a.name}
                </span>
                <span className="meta">
                  {a.pinned ? '📌 ' : ''}
                  {formatFrac(a.width)}" @ {formatFrac(a.mountHeight)}"
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="section-title">Windows</div>
      <div className="field-hint" style={{ marginBottom: 6 }}>
        Cuts a real opening through the active wall. Not part of any run — cabinets neither move it nor pack
        around it.
      </div>
      <button className="sm" onClick={addWindow}>
        Add a window
      </button>
      {(project.windows ?? []).length > 0 && (
        <div className="list" style={{ marginTop: 6 }}>
          {(project.windows ?? []).map((w) => {
            const wallIndex = project.room.walls.findIndex((x) => x.id === w.wallId);
            return (
              <button
                key={w.id}
                className={`list-item${w.id === selectedWindowId ? ' active' : ''}`}
                onClick={() => selectWindow(w.id)}
                style={w.hidden ? { opacity: 0.45 } : undefined}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {w.name}
                </span>
                <span className="meta">
                  W{wallIndex + 1} · {formatFrac(w.width)}×{formatFrac(w.height)}"
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="section-title">Bar Tops</div>
      <div className="field-hint" style={{ marginBottom: 6 }}>
        A raised bar behind a run: a pony wall with its own slab. It does not change the cabinets in front of it.
      </div>
      <button className="sm" onClick={addBarTop}>
        Add a bar top
      </button>
      {(project.barTops ?? []).length > 0 && (
        <div className="list" style={{ marginTop: 6 }}>
          {(project.barTops ?? []).map((b) => (
            <button
              key={b.id}
              className={`list-item${b.id === selectedBarTopId ? ' active' : ''}`}
              onClick={() => selectBarTop(b.id)}
            >
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {b.name}
              </span>
              <span className="meta">
                {formatFrac(b.length)}" @ {formatFrac(b.wallHeight)}"
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="section-title">Cabinets ({project.cabinets.length})</div>
      {project.cabinets.length === 0 && <div className="field-hint">Nothing placed yet.</div>}
      {project.cabinets.length > 1 && (
        <div className="field-hint" style={{ marginBottom: 5 }}>
          Drag to reorder — the run re-flows left to right to match.
        </div>
      )}
      <div className="list">
        {project.cabinets.map((c, i) => (
          <button
            key={c.id}
            className={`list-item${c.id === selectedId ? ' active' : ''}${dragOver === i ? ' drop-target' : ''}`}
            onClick={() => select(c.id)}
            draggable
            onDragStart={(e) => {
              setDragIndex(i);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOver !== i) setDragOver(i);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setDragOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null && dragIndex !== i) reorderCabinet(project.cabinets[dragIndex].id, i);
              setDragIndex(null);
              setDragOver(null);
            }}
            style={c.excluded ? { opacity: 0.45 } : undefined}
          >
            <span className="drag-grip" title="Drag to reorder">⠿</span>
            <span className={`chip ${c.type}`}>{c.type}</span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {c.name}
            </span>
            <span className="meta">{formatFrac(c.width)}"</span>
          </button>
        ))}
      </div>

      {project.cabinets.length > 1 && (
        <div className="stack" style={{ marginTop: 10 }}>
          <button onClick={autoArrange}>Re-flow runs (clears overlaps)</button>
          <button onClick={alignWallTops}>Align wall cabinet tops</button>
        </div>
      )}
    </div>
  );
}

function DesignViewport() {
  const project = useProject((s) => s.project);
  const selectedId = useProject((s) => s.selectedCabinetId);
  const select = useProject((s) => s.select);
  const showDoors = useProject((s) => s.showDoors);
  const toggleDoors = useProject((s) => s.toggleDoors);
  const drawersOpen = useProject((s) => s.drawersOpen);
  const toggleDrawers = useProject((s) => s.toggleDrawers);
  const updateView = useProject((s) => s.updateView);
  const showCounters = project.view?.showCountertops ?? true;
  const applyViewPreset = useProject((s) => s.applyViewPreset);
  const showDimensions = useProject((s) => s.showDimensions);
  const toggleDimensions = useProject((s) => s.toggleDimensions);
  const toggleWallHidden = useProject((s) => s.toggleWallHidden);
  const toggleBarTopHidden = useProject((s) => s.toggleBarTopHidden);
  const showAllWalls = useProject((s) => s.showAllWalls);
  const mode = useRoute((s) => s.mode);
  const setMode = useRoute((s) => s.setMode);

  const autoArrange = useProject((s) => s.autoArrange);
  const collisions = useMemo(
    () => findCollisions(project.cabinets, project.appliances),
    [project.cabinets, project.appliances],
  );
  const clearances = useMemo(() => layoutWarnings(project), [project]);

  return (
    <div className="main">
      <div className="viewport">
        {mode === '3d' ? (
          <Suspense fallback={<div className="empty">Loading the 3D view…</div>}>
            <Scene3D />
          </Suspense>
        ) : (
          <div style={{ position: 'absolute', inset: 0, padding: 20 }}>
            <PlanView project={project} selectedId={selectedId} onSelect={select} showDims={showDimensions} />
          </div>
        )}
      </div>

      <div className="viewport-overlay">
        <div className="segmented" role="group" aria-label="View">
          <button aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>3D</button>
          <button aria-pressed={mode === 'plan'} onClick={() => setMode('plan')}>Plan</button>
        </div>
        <span className="divider" />
        <button className="sm toggle" aria-pressed={showDimensions} onClick={toggleDimensions}>
          {showDimensions ? 'Hide dims' : 'Show dims'}
        </button>
        {mode === '3d' && (
          <>
            <button className="sm toggle" aria-pressed={showDoors} onClick={toggleDoors}>
              {showDoors ? 'Hide doors' : 'Show doors'}
            </button>
            <button
              className="sm toggle"
              aria-pressed={drawersOpen}
              onClick={toggleDrawers}
              title="Slide every drawer open to see the boxes behind the fronts"
            >
              {drawersOpen ? 'Close drawers' : 'Open drawers'}
            </button>
            <button
              className="sm toggle"
              aria-pressed={!showCounters}
              onClick={() => updateView({ showCountertops: !showCounters })}
              title="Take the countertops off to see the tops of the boxes, stretchers and squaring blocks"
            >
              {showCounters ? 'Hide counters' : 'Show counters'}
            </button>
            <select
              className="sm"
              style={{ width: 'auto' }}
              value=""
              onChange={(e) => {
                if (e.target.value) applyViewPreset(e.target.value);
                e.target.value = '';
              }}
              title="Presentation look"
            >
              <option value="">Look…</option>
              {VIEW_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {(collisions.length > 0 || clearances.length > 0) && (
        <div className="viewport-alerts">
          {collisions.length > 0 && (
            <div className="alert bad">
              <strong>
                {collisions.length} overlap{collisions.length === 1 ? '' : 's'}: these occupy the same space
              </strong>
              <div style={{ fontSize: 12, marginTop: 3 }}>
                {collisions.slice(0, 4).map((c, i) => (
                  <div key={i}>
                    {c.aName} ↔ {c.bName}
                  </div>
                ))}
                {collisions.length > 4 && <div>…and {collisions.length - 4} more</div>}
              </div>
              <button className="sm" style={{ marginTop: 8 }} onClick={autoArrange}>
                Re-flow runs to fix
              </button>
            </div>
          )}
          {clearances.length > 0 && (
            <div className="alert warn">
              <strong>Clearance</strong>
              <ul style={{ fontSize: 12 }}>
                {clearances.slice(0, 3).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {mode === '3d' && project.room.walls.length > 0 && (
        <div className="viewport-float" style={{ bottom: 12, right: 12 }}>
          <div className="field-hint" style={{ marginBottom: 5 }}>
            Show walls
          </div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 190 }}>
            {project.room.walls.map((w, i) => (
              <button
                key={w.id}
                className="sm toggle"
                aria-pressed={!w.hidden}
                style={{ minWidth: 30 }}
                onClick={() => toggleWallHidden(w.id)}
                title={w.hidden ? `Wall ${i + 1} is hidden` : `Hide wall ${i + 1} to see past it`}
              >
                {i + 1}
              </button>
            ))}
            {(project.room.walls.some((w) => w.hidden) ||
              (project.barTops ?? []).some((b) => b.hidden)) && (
              <button className="sm" onClick={showAllWalls}>
                All
              </button>
            )}
          </div>

          {/*
            Bar walls hide the same way a room wall does, and for the same
            reason: a 42" wall standing in front of a run blocks the very
            cabinets you are trying to look at.
          */}
          {(project.barTops ?? []).length > 0 && (
            <>
              <div className="field-hint" style={{ margin: '7px 0 5px' }}>
                Show bar walls
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 190 }}>
                {(project.barTops ?? []).map((b, i) => (
                  <button
                    key={b.id}
                    className="sm toggle"
                    aria-pressed={!b.hidden}
                    style={{ minWidth: 30 }}
                    onClick={() => toggleBarTopHidden(b.id)}
                    title={b.hidden ? `${b.name} is hidden` : `Hide ${b.name} to see the run behind it`}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className="viewport-legend">
        {mode === '3d'
          ? 'Drag to orbit, scroll to zoom, right-drag to pan. Click a cabinet to edit it.'
          : 'Click a cabinet to edit it. Grid squares are 12".'}
      </div>
    </div>
  );
}

function ProjectOverview({ onPick }: { onPick: (id: string) => void }) {
  const project = useProject((s) => s.project);
  const setView = useProject((s) => s.setView);
  const showPrices = useCan('prices');
  const showMaterials = useCan('materials');
  const est = useMemo(() => {
    try {
      return computeEstimate(project);
    } catch {
      return null;
    }
  }, [project]);

  if (project.cabinets.length === 0) {
    return (
      <div>
        <div className="section-title">Getting Started</div>
        <p className="muted">
          Pick a cabinet from the library on the left. It drops into the run and you can size it, choose materials, and
          add doors and drawers here.
        </p>
        <p className="muted">
          Everything downstream — the cut list, the sheet layouts, and the estimate — is generated from what you build,
          so it stays in step as you make changes.
        </p>
        <div className="section-title">Before You Quote</div>
        <p className="muted">
          Open <button className="sm ghost" onClick={() => { useRoute.getState().setSection('materials'); setView('settings'); }}>Settings → Materials</button> and replace
          the default prices with your supplier's. The defaults are realistic but they are not your numbers.
        </p>
      </div>
    );
  }

  const lf = linearFeet(project.cabinets);

  return (
    <div>
      <div className="section-title">Project</div>
      {showPrices && (
        <div className="kpi" style={{ marginBottom: 8 }}>
          <div className="k">Client price</div>
          <div className="v" style={{ color: 'var(--accent-2)' }}>{est ? money(est.clientTotal) : '—'}</div>
          <div className="s">{est ? `${(est.effectiveMarginPct * 100).toFixed(0)}% margin · ${est.laborHours.total.toFixed(0)} shop hours` : ''}</div>
        </div>
      )}

      <table>
        <tbody>
          <tr><td>Base run</td><td className="num">{lf.base.toFixed(1)} lf</td></tr>
          <tr><td>Wall run</td><td className="num">{lf.wall.toFixed(1)} lf</td></tr>
          <tr><td>Tall</td><td className="num">{lf.tall.toFixed(1)} lf</td></tr>
          {est && showMaterials && (
            <>
              <tr><td>Sheets</td><td className="num">{est.takeoff.sheetResults.reduce((a, r) => a + r.sheets.length, 0)}</td></tr>
              <tr><td>Board feet</td><td className="num">{est.takeoff.lumberPlans.reduce((a, p) => a + p.grossBoardFeet, 0).toFixed(0)}</td></tr>
              <tr><td>Finished area</td><td className="num">{est.finishSqFt.toFixed(0)} sq ft</td></tr>
            </>
          )}
        </tbody>
      </table>

      {est && est.warnings.length > 0 && (
        <div className="alert warn" style={{ marginTop: 12 }}>
          <strong>{est.warnings.length} issue{est.warnings.length === 1 ? '' : 's'}</strong>
          <ul>
            {est.warnings.slice(0, 5).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="section-title">Cabinets</div>
      <div className="list">
        {project.cabinets.map((c) => (
          <button key={c.id} className="list-item" onClick={() => onPick(c.id)}>
            <span className={`chip ${c.type}`}>{c.type}</span>
            <span style={{ flex: 1 }}>{c.name}</span>
            <span className="meta">
              {showPrices && est?.perCabinet.find((p) => p.cabinetId === c.id)
                ? money(est.perCabinet.find((p) => p.cabinetId === c.id)!.price)
                : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The cabinet mark from the favicon: a tall door beside a wall box over a drawer. */
function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" style={{ fill: 'var(--accent)' }} />
      <rect x="6" y="6" width="8.5" height="20" rx="1.2" style={{ fill: 'var(--on-accent)' }} />
      <rect x="17" y="6" width="9" height="11" rx="1.2" style={{ fill: 'var(--on-accent)' }} />
      <rect x="17" y="19.5" width="9" height="6.5" rx="1.2" style={{ fill: 'var(--on-accent)' }} opacity="0.6" />
    </svg>
  );
}
