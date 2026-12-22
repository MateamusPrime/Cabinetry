import { useRef, useState } from 'react';
import type { Axis, CustomPart } from '../../domain/types';
import {
  designBounds,
  magnetize,
  magnetizeFace,
  movePart,
  PART_KINDS,
  partAxes,
  partNotches,
  resizePart,
} from '../../domain/customDesign';
import { notchedOutline } from '../../domain/notches';
import { formatFrac } from '../../domain/units';

/**
 * Flat drawings of a designed cabinet, one per direction, where parts can be
 * picked, dragged and resized with the mouse. They work on any machine, with
 * or without 3D graphics, and they are the exact way to line a part up.
 *
 * Each view maps two of the cabinet's directions onto the screen:
 *   front  x across, y up
 *   side   z across (front on the right), y up — seen from the left
 *   top    x across, z down the page (front at the bottom)
 */
export type FlatView = 'front' | 'side' | 'top';

interface ViewAxes {
  h: Axis;
  v: Axis;
  /** The direction looked along, which decides what is drawn on top. */
  depth: Axis;
  /** Screen y grows down, so "up" directions are flipped. */
  flipV: boolean;
  /** Nearer parts have a larger value along `depth` (front, left side) or smaller. */
  nearIsHigh: boolean;
  title: string;
}

export const VIEW_AXES: Record<FlatView, ViewAxes> = {
  front: { h: 'x', v: 'y', depth: 'z', flipV: true, nearIsHigh: true, title: 'Front' },
  side: { h: 'z', v: 'y', depth: 'x', flipV: true, nearIsHigh: false, title: 'Left side' },
  top: { h: 'x', v: 'z', depth: 'y', flipV: false, nearIsHigh: true, title: 'Top' },
};

const pos = (p: CustomPart, a: Axis) => (a === 'x' ? p.x : a === 'y' ? p.y : p.z);
const size = (p: CustomPart, a: Axis) => (a === 'x' ? p.w : a === 'y' ? p.h : p.d);

const ROLE_CLASS: Record<string, string> = {
  door: 'front',
  drawerFront: 'front',
  frame: 'front',
  filler: 'front',
  back: 'back',
  kick: 'kick',
};

type Drag =
  | { mode: 'move'; id: string; startX: number; startY: number; part: CustomPart }
  | { mode: 'resize'; id: string; axis: Axis; face: 'min' | 'max'; startX: number; startY: number; part: CustomPart; along: 'h' | 'v' };

export function DesignView2D({
  view,
  parts,
  selectedId,
  snap,
  magnet = true,
  onSelect,
  onPreview,
  onCommit,
}: {
  view: FlatView;
  parts: CustomPart[];
  selectedId: string | null;
  snap: number;
  /** Catch against other parts' faces while dragging. */
  magnet?: boolean;
  onSelect: (id: string | null) => void;
  /** A part as it stands mid-drag, or null when the drag ends. */
  onPreview: (p: CustomPart | null) => void;
  onCommit: (p: CustomPart) => void;
}) {
  const ax = VIEW_AXES[view];
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const b = designBounds(parts) ?? { x0: 0, y0: 0, z0: 0, x1: 24, y1: 30, z1: 24 };
  const lo = (a: Axis) => (a === 'x' ? b.x0 : a === 'y' ? b.y0 : b.z0);
  const hi = (a: Axis) => (a === 'x' ? b.x1 : a === 'y' ? b.y1 : b.z1);
  const spanH = Math.max(1, hi(ax.h) - lo(ax.h));
  const spanV = Math.max(1, hi(ax.v) - lo(ax.v));
  const pad = Math.max(4, Math.max(spanH, spanV) * 0.12);

  // Screen position of a point given in cabinet inches.
  const sx = (v: number) => v;
  const sy = (v: number) => (ax.flipV ? hi(ax.v) + lo(ax.v) - v : v);
  const vb = `${lo(ax.h) - pad} ${lo(ax.v) - pad} ${spanH + 2 * pad} ${spanV + 2 * pad}`;

  // Draw far parts first so the near ones sit on top.
  const ordered = [...parts].sort((p, q) => {
    const a = pos(p, ax.depth) + size(p, ax.depth);
    const c = pos(q, ax.depth) + size(q, ax.depth);
    return ax.nearIsHigh ? a - c : c - a;
  });
  // The selected part is always drawn last, so its handles can be reached.
  const sel = ordered.find((p) => p.id === selectedId);
  const drawn = sel ? [...ordered.filter((p) => p.id !== selectedId), sel] : ordered;

  /** Inches moved since the pointer went down, in this view's directions. */
  const toInches = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const m = typeof svg?.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    if (!svg || !m || typeof svg.createSVGPoint !== 'function') return { x: clientX, y: clientY };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const r = pt.matrixTransform(m.inverse());
    return { x: r.x, y: r.y };
  };

  const begin = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag(d);
  };

  const moved = (e: React.PointerEvent): CustomPart | null => {
    if (!drag) return null;
    const now = toInches(e.clientX, e.clientY);
    const dh = now.x - drag.startX;
    // Screen y runs down; an "up" direction moves the other way.
    const dv = (now.y - drag.startY) * (ax.flipV ? -1 : 1);
    // Faces of the other parts catch the one being dragged when it comes close.
    const others = parts.filter((p) => p.id !== drag.id);
    const catchAt = Math.max(spanH, spanV) / 80;
    if (drag.mode === 'move') {
      const p = movePart(drag.part, { [ax.h]: dh, [ax.v]: dv }, snap);
      return magnet ? magnetize(p, others, [ax.h, ax.v], catchAt) : p;
    }
    const p = resizePart(drag.part, drag.axis, drag.face, drag.along === 'h' ? dh : dv, snap);
    return magnet ? magnetizeFace(p, others, drag.axis, drag.face, catchAt) : p;
  };

  const stroke = Math.max(spanH, spanV) / 300;
  const handle = Math.max(spanH, spanV) / 45;

  return (
    <svg
      ref={svgRef}
      className="design-view"
      viewBox={vb}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${ax.title} view of the cabinet`}
      onPointerDown={() => onSelect(null)}
      onPointerMove={(e) => {
        const p = moved(e);
        if (p) onPreview(p);
      }}
      onPointerUp={(e) => {
        const p = moved(e);
        setDrag(null);
        onPreview(null);
        if (p && JSON.stringify(p) !== JSON.stringify(drag?.part)) onCommit(p);
      }}
      onPointerCancel={() => {
        setDrag(null);
        onPreview(null);
      }}
    >
      <text className="design-view-title" x={lo(ax.h) - pad + pad * 0.25} y={lo(ax.v) - pad + pad * 0.6} fontSize={pad * 0.45}>
        {ax.title}
      </text>
      {drawn.map((p) => {
        const x0 = sx(pos(p, ax.h));
        const w = size(p, ax.h);
        const vTop = ax.flipV ? pos(p, ax.v) + size(p, ax.v) : pos(p, ax.v);
        const y0 = sy(vTop);
        const h = size(p, ax.v);
        const role = PART_KINDS[p.kind]?.role ?? 'box';
        const isSel = p.id === selectedId;
        const outline = notchedPoints(p, parts, ax, sx, sy);
        const shape = {
          className: `design-part ${ROLE_CLASS[role] ?? 'box'}${isSel ? ' selected' : ''}`,
          strokeWidth: isSel ? stroke * 2.2 : stroke,
          onPointerDown: (e: React.PointerEvent<SVGElement>) => {
            onSelect(p.id);
            const at = toInches(e.clientX, e.clientY);
            begin(e, { mode: 'move', id: p.id, startX: at.x, startY: at.y, part: p });
          },
        };
        const title = (
          <title>
            {p.name}: {formatFrac(p.w)}" × {formatFrac(p.h)}" × {formatFrac(p.d)}"
          </title>
        );
        return (
          <g key={p.id}>
            {outline ? (
              <polygon {...shape} points={outline}>
                {title}
              </polygon>
            ) : (
              <rect {...shape} x={x0} y={y0} width={w} height={h}>
                {title}
              </rect>
            )}
            {isSel && (
              <>
                {/* A handle on each edge drags that face of the part. */}
                {(
                  [
                    { along: 'h', face: 'min', cx: x0, cy: y0 + h / 2 },
                    { along: 'h', face: 'max', cx: x0 + w, cy: y0 + h / 2 },
                    { along: 'v', face: ax.flipV ? 'max' : 'min', cx: x0 + w / 2, cy: y0 },
                    { along: 'v', face: ax.flipV ? 'min' : 'max', cx: x0 + w / 2, cy: y0 + h },
                  ] as const
                ).map((hd) => (
                  <rect
                    key={`${hd.along}-${hd.face}`}
                    className="design-handle"
                    x={hd.cx - handle / 2}
                    y={hd.cy - handle / 2}
                    width={handle}
                    height={handle}
                    strokeWidth={stroke}
                    style={{ cursor: hd.along === 'h' ? 'ew-resize' : 'ns-resize' }}
                    onPointerDown={(e) => {
                      const at = toInches(e.clientX, e.clientY);
                      begin(e, {
                        mode: 'resize',
                        id: p.id,
                        axis: hd.along === 'h' ? ax.h : ax.v,
                        face: hd.face,
                        along: hd.along,
                        startX: at.x,
                        startY: at.y,
                        part: p,
                      });
                    }}
                  />
                ))}
              </>
            )}
          </g>
        );
      })}
      {/* Overall size along each edge of the drawing. */}
      <text
        className="design-dim"
        x={lo(ax.h) + spanH / 2}
        y={hi(ax.v) + pad * 0.55}
        fontSize={pad * 0.36}
        textAnchor="middle"
      >
        {formatFrac(spanH)}"
      </text>
      <text
        className="design-dim"
        x={lo(ax.h) - pad * 0.25}
        y={lo(ax.v) + spanV / 2}
        fontSize={pad * 0.36}
        textAnchor="end"
        dominantBaseline="middle"
      >
        {formatFrac(spanV)}"
      </text>
    </svg>
  );
}

/**
 * A notched part's outline in this view's screen terms, when the view looks
 * straight at the face the notch is cut from (a side's toe notch in the side
 * view). Null where the part is a plain rectangle here.
 */
export function notchedPoints(
  p: CustomPart,
  parts: CustomPart[],
  ax: ViewAxes,
  sx: (n: number) => number,
  sy: (n: number) => number,
): string | null {
  if (partAxes(p).thick !== ax.depth) return null;
  const notches = partNotches(p, parts);
  if (!notches.length) return null;
  const { uAxis, vAxis } = notches[0];
  const pts = notchedOutline(
    size(p, uAxis),
    size(p, vAxis),
    notches.map((n) => n.notch),
  );
  return pts
    .map(([a, b]) => {
      const world = { [uAxis]: pos(p, uAxis) + a, [vAxis]: pos(p, vAxis) + b } as Record<Axis, number>;
      return `${sx(world[ax.h])},${sy(world[ax.v])}`;
    })
    .join(' ');
}
