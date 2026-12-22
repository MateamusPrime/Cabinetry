import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Cabinet, CustomPart, CustomPartKind, Project } from '../../domain/types';
import {
  duplicatePart,
  mirrorPart,
  overlappingParts,
  PART_KIND_ORDER,
  PART_KINDS,
  matchStockThickness,
  partForCabinet,
  partStockThickness,
  withThickness,
} from '../../domain/customDesign';
import { generateCabinetParts, specFor } from '../../domain/partsGenerator';
import { materialThickness } from '../../domain/materials';
import { formatFrac } from '../../domain/units';
import { useProject } from '../../store/useProject';
import { DesignView2D, type FlatView } from './DesignViews2D';
import { PartInspector } from './PartInspector';
import { SaveToMyCabinets } from '../MyCabinets';
import type { GizmoMode } from './Designer3D';

// The 3D engine is loaded only when the designer's 3D view is on screen.
const Designer3D = lazy(() => import('./Designer3D'));

type Layout = 'four' | '3d' | FlatView;

const SNAPS: { value: number; label: string }[] = [
  { value: 1 / 16, label: '1/16"' },
  { value: 1 / 8, label: '1/8"' },
  { value: 1 / 4, label: '1/4"' },
  { value: 1 / 2, label: '1/2"' },
  { value: 1, label: '1"' },
  { value: 0, label: 'Off' },
];

/** Whether this browser can draw 3D at all. Checked once. */
let webgl: boolean | null = null;
function hasWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webgl = false;
  }
  return webgl;
}

const NO_3D = (
  <div className="empty">
    <p>The 3D view needs graphics this browser isn't offering. The front, side and top views work the same way.</p>
  </div>
);

/** If the 3D view can't start (no graphics), the flat views carry on. */
class ThreeBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed || !hasWebGL()) return NO_3D;
    return this.props.children;
  }
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/**
 * The part-by-part designer: a full page for building one cabinet from
 * individual parts, in 3D and in flat front, side and top views. Every edit
 * is an ordinary edit to the job, so undo, saving and sync all just work.
 */
export function DesignerPage() {
  const project = useProject((s) => s.project);
  const selectedId = useProject((s) => s.selectedCabinetId);
  const cabinet = project.cabinets.find((c) => c.id === selectedId) ?? null;

  if (!cabinet || !cabinet.design) return <DesignerStart project={project} cabinet={cabinet} />;
  return <Designer key={cabinet.id} cabinet={cabinet} project={project} />;
}

function DesignerStart({ project, cabinet }: { project: Project; cabinet: Cabinet | null }) {
  const addCabinet = useProject((s) => s.addCabinet);
  const convert = useProject((s) => s.convertToDesign);
  const select = useProject((s) => s.select);
  const setView = useProject((s) => s.setView);
  const designed = project.cabinets.filter((c) => c.design);
  return (
    <div className="main pad">
      <div className="designer-start">
        <div className="between">
          <h2>Cabinet designer</h2>
          <button className="sm" onClick={() => setView('design')}>
            Back to 3D Design
          </button>
        </div>
        <p className="muted">
          Build a cabinet one part at a time: sides, shelves, dividers, backs, doors, drawer fronts and anything else, placed
          exactly where you want them. It goes in the run like any cabinet, and its parts go on the cut list, the cut diagrams
          and the estimate.
        </p>
        <div className="card">
          <h4>Start from scratch</h4>
          <div className="row">
            <button className="primary" onClick={() => addCabinet('custom-base')}>
              A base cabinet
            </button>
            <button onClick={() => addCabinet('custom-wall')}>An upper</button>
            <button onClick={() => addCabinet('custom-tall')}>A tall cabinet</button>
          </div>
          <div className="field-hint">Each starts as a plain box at the end of the active wall's run.</div>
        </div>
        {cabinet && !cabinet.design && cabinet.type !== 'filler' && (
          <div className="card">
            <h4>Start from {cabinet.name}</h4>
            <p className="field-hint">Breaks the selected cabinet into its parts so you can change any of them.</p>
            <button onClick={() => convert(cabinet.id)}>Design {cabinet.name} part by part</button>
          </div>
        )}
        {designed.length > 0 && (
          <div className="card">
            <h4>Designed cabinets in this job</h4>
            <div className="list">
              {designed.map((c) => (
                <button key={c.id} className="list-item" onClick={() => select(c.id)}>
                  <span style={{ flex: 1 }}>{c.name}</span>
                  <span className="meta">
                    {formatFrac(c.width)}" × {formatFrac(c.height)}" · {c.design!.parts.length} parts
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Designer({ cabinet, project }: { cabinet: Cabinet; project: Project }) {
  const updateDesign = useProject((s) => s.updateDesign);
  const updateCabinet = useProject((s) => s.updateCabinet);
  const setView = useProject((s) => s.setView);
  const parts = cabinet.design!.parts;

  const [partId, setPartId] = useState<string | null>(parts[0]?.id ?? null);
  const [preview, setPreview] = useState<{ part: CustomPart; from: '2d' | '3d' } | null>(null);
  const [layout, setLayout] = useState<Layout>('four');
  const [gizmo, setGizmo] = useState<GizmoMode>('translate');
  const [snap, setSnap] = useState(1 / 16);
  const [magnet, setMagnet] = useState(true);
  const [showFronts, setShowFronts] = useState(true);
  const [adding, setAdding] = useState<CustomPartKind>('shelf');

  const selected = parts.find((p) => p.id === partId) ?? null;
  const shown = useMemo(
    () => (preview ? parts.map((p) => (p.id === preview.part.id ? preview.part : p)) : parts),
    [parts, preview],
  );
  // The gizmo moves its own mesh; feeding its preview back in would move it twice.
  const shown3d = preview?.from === '3d' ? parts : shown;

  /** `key` undefined: typing in a box, which groups into one undo step. null: a step of its own. */
  const edit = (fn: (ps: CustomPart[]) => CustomPart[], key?: string | null) => updateDesign(cabinet.id, fn, key);
  const commitPart = (p: CustomPart) => {
    const before = parts.find((x) => x.id === p.id);
    if (before && JSON.stringify(before) === JSON.stringify(p)) return;
    edit((ps) => ps.map((x) => (x.id === p.id ? p : x)), null);
  };
  const patchSelected = (patch: Partial<CustomPart>) => {
    if (!selected) return;
    edit((ps) => ps.map((x) => (x.id === selected.id ? { ...x, ...patch } : x)));
  };
  const t = materialThickness(project.materials, cabinet.boxMaterialId);

  const spec = specFor(cabinet, project.defaults);
  const addPart = (kind: CustomPartKind) => {
    // A new part comes in at the thickness the cut list will cut it at.
    const drawn = partForCabinet(kind, cabinet, t);
    const p = kind === 'block' ? drawn : withThickness(drawn, partStockThickness(cabinet, drawn, project, spec), cabinet);
    edit((ps) => [...ps, p], null);
    setPartId(p.id);
  };
  const removeSelected = () => {
    if (!selected) return;
    const idx = parts.findIndex((p) => p.id === selected.id);
    edit((ps) => ps.filter((p) => p.id !== selected.id), null);
    setPartId(parts[idx + 1]?.id ?? parts[idx - 1]?.id ?? null);
  };
  const duplicateSelected = () => {
    if (!selected) return;
    const copy = duplicatePart(parts, selected);
    edit((ps) => [...ps, copy], null);
    setPartId(copy.id);
  };
  const mirrorSelected = () => {
    if (!selected) return;
    const copy = mirrorPart(parts, selected, cabinet.width);
    edit((ps) => [...ps, copy], null);
    setPartId(copy.id);
  };

  // Keyboard: arrows nudge by the snap step (Shift for an inch), Page Up and
  // Page Down move front to back, Delete removes, Ctrl+D duplicates.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || !selected) return;
      const step = e.shiftKey ? 1 : snap || 1 / 16;
      const nudge: Record<string, Partial<CustomPart>> = {
        ArrowLeft: { x: selected.x - step },
        ArrowRight: { x: selected.x + step },
        ArrowUp: { y: selected.y + step },
        ArrowDown: { y: selected.y - step },
        PageUp: { z: selected.z - step },
        PageDown: { z: selected.z + step },
      };
      if (nudge[e.key]) {
        e.preventDefault();
        edit((ps) => ps.map((x) => (x.id === selected.id ? { ...x, ...nudge[e.key] } : x)), `nudge:${selected.id}`);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (e.key === 'Escape') {
        setPartId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const { parts: cut, warnings } = useMemo(() => generateCabinetParts(cabinet, project), [cabinet, project]);
  const overlaps = useMemo(() => overlappingParts(parts), [parts]);
  const matchThickness = useProject((s) => s.matchStockThickness);
  const thicknessFixes = matchStockThickness(cabinet, project, spec).changed;
  const overlapIds = new Set(overlaps.flatMap(([a, b]) => [a.id, b.id]));

  const flat = (v: FlatView) => (
    <div className="design-pane" key={v}>
      <DesignView2D
        view={v}
        parts={shown}
        selectedId={partId}
        snap={snap}
        magnet={magnet}
        onSelect={setPartId}
        onPreview={(p) => setPreview(p ? { part: p, from: '2d' } : null)}
        onCommit={commitPart}
      />
    </div>
  );
  const three = (
    <div className="design-pane design-pane-3d" key="3d">
      <ThreeBoundary>
        <Suspense fallback={<div className="empty">Loading the 3D view…</div>}>
          <Designer3D
            cabinet={cabinet}
            project={project}
            parts={shown3d}
            selectedId={partId}
            mode={gizmo}
            snap={snap}
            showFronts={showFronts}
            onSelect={setPartId}
            onPreview={(p) => setPreview(p ? { part: p, from: '3d' } : null)}
            onCommit={commitPart}
          />
        </Suspense>
      </ThreeBoundary>
      <div className="design-pane-tools">
        <div className="segmented" role="group" aria-label="What dragging does">
          <button aria-pressed={gizmo === 'translate'} onClick={() => setGizmo('translate')}>
            Move
          </button>
          <button aria-pressed={gizmo === 'scale'} onClick={() => setGizmo('scale')}>
            Resize
          </button>
        </div>
        <button className="sm toggle" aria-pressed={!showFronts} onClick={() => setShowFronts(!showFronts)}>
          {showFronts ? 'Hide fronts' : 'Show fronts'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="designer">
      <div className="designer-bar">
        <button className="sm" onClick={() => setView('design')}>
          Back to 3D Design
        </button>
        <input
          className="designer-name"
          aria-label="Cabinet name"
          value={cabinet.name}
          onChange={(e) => updateCabinet(cabinet.id, { name: e.target.value })}
        />
        <span className="field-hint" style={{ margin: 0 }}>
          {formatFrac(cabinet.width)}" W × {formatFrac(cabinet.height)}" H × {formatFrac(cabinet.depth)}" D ·{' '}
          {cabinet.type === 'wall' ? 'wall run' : 'base run'}
        </span>
        <span style={{ flex: 1 }} />
        <div className="segmented" role="group" aria-label="Views">
          {(
            [
              ['four', 'All views'],
              ['3d', '3D'],
              ['front', 'Front'],
              ['side', 'Side'],
              ['top', 'Top'],
            ] as const
          ).map(([v, label]) => (
            <button key={v} aria-pressed={layout === v} onClick={() => setLayout(v)}>
              {label}
            </button>
          ))}
        </div>
        <label className="designer-snap">
          Snap
          <select className="sm" value={String(snap)} onChange={(e) => setSnap(Number(e.target.value))}>
            {SNAPS.map((s) => (
              <option key={s.label} value={String(s.value)}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="sm toggle"
          aria-pressed={magnet}
          title="While dragging in the front, side and top views, a part's edge catches on the faces of the others"
          onClick={() => setMagnet(!magnet)}
        >
          Catch to parts
        </button>
      </div>

      <div className="designer-body">
        <aside className="designer-side">
          <div className="section-title">Add a part</div>
          <div className="row">
            <select aria-label="Kind of part" value={adding} onChange={(e) => setAdding(e.target.value as CustomPartKind)}>
              {PART_KIND_ORDER.map((k) => (
                <option key={k} value={k}>
                  {PART_KINDS[k].label}
                </option>
              ))}
            </select>
            <button className="primary" style={{ flex: '0 0 auto' }} onClick={() => addPart(adding)}>
              Add
            </button>
          </div>
          <div className="field-hint">Lands where that part usually goes. Drag it or type its numbers to place it.</div>

          <div className="section-title">Parts ({parts.length})</div>
          <div className="list designer-parts">
            {parts.map((p) => (
              <button
                key={p.id}
                className={`list-item${p.id === partId ? ' active' : ''}`}
                onClick={() => setPartId(p.id)}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {overlapIds.has(p.id) ? '⚠ ' : ''}
                  {p.name}
                </span>
                <span className="meta">
                  {formatFrac(p.w)} × {formatFrac(p.h)} × {formatFrac(p.d)}
                </span>
              </button>
            ))}
            {parts.length === 0 && <div className="field-hint">No parts yet. Add one above.</div>}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="sm" disabled={!selected} onClick={duplicateSelected} title="Ctrl+D">
              Duplicate
            </button>
            <button className="sm" disabled={!selected} onClick={mirrorSelected} title="Adds a copy on the other side">
              Mirror
            </button>
            <button className="sm danger" disabled={!selected} onClick={removeSelected} title="Delete key">
              Delete
            </button>
          </div>
          <div className="field-hint">
            Arrow keys nudge by the snap step, Shift for an inch, Page Up and Page Down move back and forward.
          </div>

          <div className="section-title">Keep it</div>
          <SaveToMyCabinets cabinet={cabinet} />
        </aside>

        <div className={`designer-views layout-${layout}`}>
          {layout === 'four' && [three, flat('front'), flat('side'), flat('top')]}
          {layout === '3d' && three}
          {(layout === 'front' || layout === 'side' || layout === 'top') && flat(layout)}
        </div>

        <aside className="designer-side right">
          {selected ? (
            <>
              <div className="section-title">{selected.name || 'Part'}</div>
              <PartInspector cabinet={cabinet} project={project} part={selected} parts={parts} onChange={patchSelected} />
            </>
          ) : (
            <div className="field-hint">Pick a part in the list or in a view to change it.</div>
          )}

          {(warnings.length > 0 || overlaps.length > 0) && (
            <div className="alert warn" style={{ marginTop: 10 }}>
              <strong>Check this cabinet</strong>
              <ul>
                {warnings.map((w, i) => (
                  <li key={i}>{w.replace(`${cabinet.name}: `, '')}</li>
                ))}
              </ul>
              {thicknessFixes > 0 && (
                <button className="sm" onClick={() => matchThickness(cabinet.id)}>
                  Match material thickness ({thicknessFixes} part{thicknessFixes === 1 ? '' : 's'})
                </button>
              )}
              {overlaps.length > 0 && (
                <div className="field-hint">Parts may run into each other up to a dado's depth without a warning.</div>
              )}
            </div>
          )}

          <div className="section-title">Cut list for this cabinet ({cut.reduce((a, p) => a + p.qty, 0)})</div>
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Part</th>
                  <th className="num">Qty</th>
                  <th className="num">L</th>
                  <th className="num">W</th>
                  <th className="num">T</th>
                </tr>
              </thead>
              <tbody>
                {cut.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td className="num">{p.qty}</td>
                    <td className="num">{formatFrac(p.length)}</td>
                    <td className="num">{formatFrac(p.width)}</td>
                    <td className="num">{formatFrac(p.thickness)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="field-hint">
            These go on the job's cut list, cut diagrams, DXF and estimate with everything else. Draw parts at the size you cut
            them; dado and rabbet allowances aren't added to hand-built parts.
          </div>
        </aside>
      </div>
    </div>
  );
}
