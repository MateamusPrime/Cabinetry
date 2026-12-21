import { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from '../store/useProject';
import { wallElevation, type ElevationItem } from '../domain/wallElevation';
import { diagramTone } from '../domain/materials';
import { formatFrac } from '../domain/units';

/** Width of an element in screen pixels, kept current as the panel resizes. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.clientWidth > 0) setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * The active wall drawn front-on and to scale, as it would be seen standing
 * in the room: every cabinet, appliance and window at its real width and
 * height, the open space at the end of each run hatched with its size, and
 * the selected cabinet in green. Click anything to select it.
 *
 * It answers "what is on this wall and where is the hole" without a trip to
 * 3D, which is the question the run numbers alone could only half answer.
 */
export function WallElevationView({ wallId }: { wallId: string }) {
  const project = useProject((s) => s.project);
  const selectedCabinetId = useProject((s) => s.selectedCabinetId);
  const selectedApplianceId = useProject((s) => s.selectedApplianceId);
  const selectedWindowId = useProject((s) => s.selectedWindowId);
  const select = useProject((s) => s.select);
  const selectAppliance = useProject((s) => s.selectAppliance);
  const selectWindow = useProject((s) => s.selectWindow);
  const [boxRef, width] = useWidth<HTMLDivElement>(280);

  const elev = useMemo(() => wallElevation(project, wallId), [project, wallId]);
  const tones = useMemo(() => {
    const m = new Map<string, string>();
    for (const mat of project.materials) m.set(mat.id, diagramTone('species' in mat ? String(mat.species ?? '') : ''));
    return m;
  }, [project.materials]);

  // An empty wall has nothing to draw; the panel stays quiet until it does.
  if (!elev || elev.length <= 0 || elev.items.length === 0) return null;

  const wallIndex = project.room.walls.findIndex((w) => w.id === wallId);
  const L = elev.length;
  const H = elev.height;
  // Room under the floor line for the overall dimension.
  const pad = { top: 2, side: 1 };
  /** Inches to screen pixels, so text keeps a readable size at any wall length. */
  const pxPerIn = Math.max(0.5, width / (L + pad.side * 2));
  const fs = 11 / pxPerIn;
  const dimBand = fs * 2.2;
  const vbH = H + pad.top + dimBand;
  const Y = (y: number) => H + pad.top - y;

  const selectedIds = new Set([selectedCabinetId, selectedApplianceId, selectedWindowId].filter(Boolean));
  const pick = (i: ElevationItem) => {
    if (i.kind === 'cabinet') select(i.id);
    else if (i.kind === 'appliance') selectAppliance(i.id);
    else selectWindow(i.id);
  };

  // Appliances go behind cabinets, so a cabinet hung over a range always
  // reads on top. Windows are drawn first of all, under the open space.
  const windows = elev.items.filter((i) => i.kind === 'window');
  const items = elev.items
    .filter((i) => i.kind !== 'window')
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'appliance' ? -1 : 1));

  const headline = (() => {
    const o = elev.over.find((x) => !x.upper) ?? elev.over[0];
    if (o) return `${o.upper ? 'Wall' : 'Base'} run is ${formatFrac(o.by)}" too long`;
    const g = elev.gaps.find((x) => !x.upper) ?? elev.gaps[0];
    if (g) return `${formatFrac(g.to - g.from)}" open on the ${g.upper ? 'wall' : 'base'} run`;
    if (items.some((i) => i.kind === 'cabinet' && !i.foreign)) return 'The runs fill this wall';
    return null;
  })();

  const label = (i: ElevationItem) => {
    const w = i.to - i.from;
    return `${i.name}, ${formatFrac(w)}" wide`;
  };

  return (
    <div className="wall-elev" ref={boxRef}>
      {headline && <div className="wall-elev-head">{headline}</div>}
      <div className="wall-elev-sub">
        Wall {wallIndex + 1} seen from the room, to scale. Click a unit to select it.
      </div>
      <svg
        viewBox={`${-pad.side} 0 ${L + pad.side * 2} ${vbH}`}
        role="group"
        aria-label={`Wall ${wallIndex + 1} elevation, ${formatFrac(L)}" long`}
        className="wall-elev-svg"
      >
        <defs>
          <pattern
            id={`gap-hatch-${wallId}`}
            width={fs * 0.7}
            height={fs * 0.7}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2={fs * 0.7} className="we-hatch" style={{ strokeWidth: 1 / pxPerIn }} />
          </pattern>
        </defs>

        {/* The wall itself, floor to the top of the drawing. */}
        <rect x={0} y={Y(H)} width={L} height={H} className="we-wall" style={{ strokeWidth: 1 / pxPerIn }} />

        {/* Windows sit behind everything: an opening, not a unit in the run. */}
        {windows.map((i) => {
          const on = selectedIds.has(i.id);
          const w = i.to - i.from;
          const h = i.y1 - i.y0;
          return (
            <g
              key={i.id}
              className={on ? 'we-unit we-window on' : 'we-unit we-window'}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={label(i)}
              onClick={() => pick(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  pick(i);
                }
              }}
            >
              <rect x={i.from} y={Y(i.y1)} width={w} height={h} style={{ strokeWidth: (on ? 2 : 1) / pxPerIn }} />
              <line
                x1={i.from + w / 2}
                x2={i.from + w / 2}
                y1={Y(i.y1)}
                y2={Y(i.y0)}
                className="we-glazing"
                style={{ strokeWidth: 1 / pxPerIn }}
              />
              <line
                x1={i.from}
                x2={i.to}
                y1={Y(i.y0 + h / 2)}
                y2={Y(i.y0 + h / 2)}
                className="we-glazing"
                style={{ strokeWidth: 1 / pxPerIn }}
              />
            </g>
          );
        })}

        {elev.gaps.map((g) => (
          <g key={g.upper ? 'gap-u' : 'gap-b'} data-testid={g.upper ? 'gap-upper' : 'gap-base'}>
            <rect
              x={g.from}
              y={Y(g.y1)}
              width={g.to - g.from}
              height={g.y1 - g.y0}
              fill={`url(#gap-hatch-${wallId})`}
              className="we-gap"
              style={{ strokeWidth: 1.2 / pxPerIn }}
            />
            {(g.to - g.from) * pxPerIn >= 26 && (
              <text
                x={(g.from + g.to) / 2}
                y={Y((g.y0 + g.y1) / 2) + fs * 0.35}
                className="we-gap-text"
                style={{ fontSize: fs }}
                textAnchor="middle"
              >
                {formatFrac(g.to - g.from)}"
              </text>
            )}
          </g>
        ))}

        {items.map((i) => {
          const w = i.to - i.from;
          const h = i.y1 - i.y0;
          const on = selectedIds.has(i.id);
          const cls = ['we-unit', `we-${i.kind}`, i.foreign ? 'foreign' : '', on ? 'on' : '']
            .filter(Boolean)
            .join(' ');
          const fill =
            i.kind === 'cabinet' && !on ? tones.get(i.faceMaterialId ?? '') ?? diagramTone('') : undefined;
          const showText = w * pxPerIn >= 24 && h * pxPerIn >= 14;
          const text = i.kind === 'cabinet' ? `${formatFrac(w)}"` : shortName(i.name);
          return (
            <g
              key={i.id}
              className={cls}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={label(i)}
              onClick={() => pick(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  pick(i);
                }
              }}
            >
              <rect
                x={i.from}
                y={Y(i.y1)}
                width={w}
                height={h}
                style={{ fill, strokeWidth: (on ? 2 : 1) / pxPerIn }}
              />
              {showText && (
                <text
                  x={i.from + w / 2}
                  y={Y(i.y0 + h / 2) + fs * 0.35}
                  textAnchor="middle"
                  style={{ fontSize: fs }}
                >
                  {text}
                </text>
              )}
            </g>
          );
        })}

        {/* Floor, then the overall length under it. */}
        <line x1={-pad.side} x2={L + pad.side} y1={Y(0)} y2={Y(0)} className="we-floor" style={{ strokeWidth: 1.5 / pxPerIn }} />
        <text x={L / 2} y={Y(0) + fs * 1.6} textAnchor="middle" className="we-dim" style={{ fontSize: fs }}>
          {formatFrac(L)}"
        </text>
      </svg>
    </div>
  );
}

/** Appliance names shortened to fit inside their outline. */
function shortName(name: string): string {
  const n = name.replace(/\s*\(.*\)\s*/, '').trim();
  if (/dishwasher/i.test(n)) return 'DW';
  if (/refrigerator|fridge/i.test(n)) return 'Fridge';
  if (/microwave/i.test(n)) return 'MW';
  return n.length > 8 ? n.slice(0, 7) + '…' : n;
}
