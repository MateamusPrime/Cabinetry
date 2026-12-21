import type { ReactNode } from 'react';
import type { ConstructionSpec } from '../domain/types';
import { formatFrac } from '../domain/units';
import { describeDoorMount } from './DoorOverlay';

/*
 * Small explanatory drawings for Settings > Construction.
 *
 * Every one of these settings is a physical thing on a cabinet, and a number
 * in a box says nothing about which edge it is measured on. Each drawing shows
 * the part the setting controls, highlighted, and redraws from the values
 * entered. Small dimensions are drawn larger than true scale (a 1/16" reveal
 * would otherwise be invisible), so the drawings explain rather than measure.
 *
 * All colour comes from the drawing tokens in index.css, so they follow the
 * light and dark themes like the plan view and the sheet layouts do.
 */

type Spec = ConstructionSpec;

/** Inches to drawing units, kept between a visible minimum and a sane maximum. */
const px = (inches: number, perInch: number, min = 2, max = 1e9) =>
  Math.max(min, Math.min(max, (Number.isFinite(inches) ? inches : 0) * perInch));

const fr = (n: number) => `${formatFrac(n)}"`;

function Diagram({
  id,
  title,
  caption,
  children,
  height = 120,
}: {
  id: string;
  title: string;
  caption: ReactNode;
  children: ReactNode;
  height?: number;
}) {
  return (
    <figure className="setting-diagram" data-diagram={id}>
      <svg viewBox={`0 0 260 ${height}`} role="img" aria-label={title}>
        <title>{title}</title>
        {children}
      </svg>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** Horizontal dimension: a measure line with end ticks and its value. */
function DimH({ x1, x2, y, label, below = false }: { x1: number; x2: number; y: number; label: string; below?: boolean }) {
  const a = Math.min(x1, x2);
  const b = Math.max(x1, x2);
  const narrow = b - a < 22;
  return (
    <g className="dg-dim">
      <line x1={a} y1={y} x2={b} y2={y} />
      <line x1={a} y1={y - 3} x2={a} y2={y + 3} />
      <line x1={b} y1={y - 3} x2={b} y2={y + 3} />
      <text
        x={narrow ? b + 3 : (a + b) / 2}
        y={below ? y + 10 : y - 3}
        textAnchor={narrow ? 'start' : 'middle'}
      >
        {label}
      </text>
    </g>
  );
}

/** Vertical dimension. */
function DimV({ y1, y2, x, label, left = false }: { y1: number; y2: number; x: number; label: string; left?: boolean }) {
  const a = Math.min(y1, y2);
  const b = Math.max(y1, y2);
  return (
    <g className="dg-dim">
      <line x1={x} y1={a} x2={x} y2={b} />
      <line x1={x - 3} y1={a} x2={x + 3} y2={a} />
      <line x1={x - 3} y1={b} x2={x + 3} y2={b} />
      <text x={left ? x - 4 : x + 4} y={(a + b) / 2 + 3} textAnchor={left ? 'end' : 'start'}>
        {label}
      </text>
    </g>
  );
}

const Note = ({ x, y, children, anchor = 'start' }: { x: number; y: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end' }) => (
  <text className="dg-note" x={x} y={y} textAnchor={anchor}>
    {children}
  </text>
);

// ---------------------------------------------------------------------------
// Style: construction and door mount
// ---------------------------------------------------------------------------

const MOUNT_TEXT: Record<Spec['doorMount'], string> = {
  fullOverlay: 'Full overlay: the door covers the front edge of the box.',
  halfOverlay: 'Half overlay: the door covers half the edge, so two doors can share one partition.',
  inset: 'Inset: the door sits inside the opening, flush with the front.',
};

export function StyleDiagram({ d }: { d: Spec }) {
  const framed = d.construction === 'faceFrame';
  // Plan view (from above) at the front of a cabinet. Front is at the bottom.
  const sL = 50;
  const sR = 196;
  const t = 12;
  const front = 74;
  const frameT = framed ? 10 : 0;
  const stile = 22;
  const faceY = front + frameT; // front face of the box or frame
  const doorT = 9;
  // Opening edges the door relates to.
  const openL = framed ? sL - 4 + stile : sL + t;
  const openR = framed ? sR + t + 4 - stile : sR;
  const outerL = framed ? sL - 4 : sL;
  const outerR = framed ? sR + t + 4 : sR + t;
  let doorX0: number;
  let doorX1: number;
  let doorY: number;
  if (d.doorMount === 'inset') {
    doorX0 = openL + 1.5;
    doorX1 = openR - 1.5;
    doorY = faceY - doorT;
  } else if (framed) {
    // Drawn to scale against the stile, so 1/2" on a 1 1/2" stile laps a third of it.
    const inches = d.doorMount === 'halfOverlay' ? d.overlay / 2 : d.overlay;
    const stileIn = d.frameStileWidth > 0 ? d.frameStileWidth : 1.5;
    const lap = Math.max(2, Math.min(stile + 2, (inches / stileIn) * stile));
    doorX0 = openL - lap;
    doorX1 = openR + lap;
    doorY = faceY + 1;
  } else {
    const lap = d.doorMount === 'fullOverlay' ? (openL - outerL) - 2 : (openL - outerL) / 2;
    doorX0 = openL - lap;
    doorX1 = openR + lap;
    doorY = faceY + 1;
  }
  const title = `${framed ? 'Face frame' : 'Frameless'} cabinet, ${describeDoorMount(d.construction, d.doorMount, d.overlay)} door, seen from above`;
  const ffInches = d.doorMount === 'halfOverlay' ? d.overlay / 2 : d.overlay;
  const mountText =
    framed && d.doorMount !== 'inset'
      ? `${fr(ffInches)} overlay: the door laps ${fr(ffInches)} onto the frame on each side of the opening.`
      : MOUNT_TEXT[d.doorMount];
  return (
    <Diagram
      id="style"
      title={title}
      caption={
        <>
          {framed
            ? 'Face frame: a hardwood frame on the front of the box carries the doors.'
            : 'Frameless: the doors hang straight on the box sides, for full access.'}{' '}
          {mountText}
        </>
      }
    >
      <Note x={8} y={14}>Seen from above, front at the bottom</Note>
      <rect className="dg-box" x={sL} y={22} width={t} height={front - 22} />
      <rect className="dg-box" x={sR} y={22} width={t} height={front - 22} />
      <rect className="dg-back" x={sL} y={22} width={sR + t - sL} height={4} />
      {framed && (
        <>
          <rect className="dg-frame" x={outerL} y={front} width={stile} height={frameT} />
          <rect className="dg-frame" x={outerR - stile} y={front} width={stile} height={frameT} />
          <Note x={outerL - 4} y={front + 8} anchor="end">frame</Note>
        </>
      )}
      <rect className="dg-hi" x={doorX0} y={doorY} width={doorX1 - doorX0} height={doorT} />
      <Note x={(doorX0 + doorX1) / 2} y={doorY + doorT + 12} anchor="middle">door</Note>
      <Note x={sL + t + 4} y={48}>box side</Note>
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Reveals
// ---------------------------------------------------------------------------

export function RevealsDiagram({ d }: { d: Spec }) {
  const framed = d.construction === 'faceFrame';
  const k = 40; // drawing units per inch, for the gaps only
  const edge = px(d.revealEdge, k, 1.5, 14);
  const between = px(d.revealBetween, k, 1.5, 16);
  const x0 = 46;
  const x1 = 214;
  const y0 = 22;
  const y1 = 104;
  const mid = (x0 + x1) / 2;
  const lap = framed ? px(d.overlay, 16, 2, 14) : 0;
  // On a face frame the doors lap onto the frame by the overlay; the opening
  // in the frame is drawn dashed behind them.
  const openX0 = x0 + 18;
  const openX1 = x1 - 18;
  const dX0 = framed ? openX0 - lap : x0 + edge;
  const dX1 = framed ? openX1 + lap : x1 - edge;
  const dY0 = framed ? y0 + 18 - lap : y0 + edge;
  const dY1 = framed ? y1 - 18 + lap : y1 - edge;
  return (
    <Diagram
      id="reveals"
      title={`Door reveals: ${fr(d.revealEdge)} at the edges, ${fr(d.revealBetween)} between doors${framed ? `, ${fr(d.overlay)} overlay` : ''}`}
      caption={
        framed
          ? `Face frame: each door laps ${fr(d.overlay)} onto the frame. The pair is split by ${fr(d.revealBetween)}. Edge reveal is used on frameless and inset work.`
          : `Frameless: ${fr(d.revealEdge)} gap left round the outside of the box, ${fr(d.revealBetween)} between the pair. Overlay only applies to face frames.`
      }
    >
      <rect className={framed ? 'dg-frame' : 'dg-box'} x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
      {framed && (
        <rect className="dg-dashed" x={openX0} y={y0 + 18} width={openX1 - openX0} height={y1 - y0 - 36} />
      )}
      <rect className="dg-hi" x={dX0} y={dY0} width={mid - between / 2 - dX0} height={dY1 - dY0} />
      <rect className="dg-hi" x={mid + between / 2} y={dY0} width={dX1 - mid - between / 2} height={dY1 - dY0} />
      <DimH x1={mid - between / 2} x2={mid + between / 2} y={14} label={`between ${fr(d.revealBetween)}`} />
      {framed ? (
        <DimH x1={dX0} x2={openX0} y={y1 + 10} label={`overlay ${fr(d.overlay)}`} below={false} />
      ) : (
        <DimH x1={x0} x2={dX0} y={y1 + 10} label={`edge ${fr(d.revealEdge)}`} />
      )}
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Face frame stock
// ---------------------------------------------------------------------------

export function FaceFrameDiagram({ d }: { d: Spec }) {
  const k = 12;
  const s = px(d.frameStileWidth, k, 4, 40);
  const r = px(d.frameRailWidth, k, 4, 34);
  const th = px(d.frameThickness, k, 3, 24);
  const x0 = 40;
  const x1 = 176;
  const y0 = 14;
  const y1 = 106;
  return (
    <Diagram
      id="faceFrame"
      title={`Face frame with ${fr(d.frameStileWidth)} stiles, ${fr(d.frameRailWidth)} rails, ${fr(d.frameThickness)} thick`}
      caption="Stiles run full height; rails sit between them. Thickness is the frame stock, shown end-on at the right."
    >
      <rect className="dg-hi" x={x0} y={y0} width={s} height={y1 - y0} />
      <rect className="dg-hi" x={x1 - s} y={y0} width={s} height={y1 - y0} />
      <rect className="dg-frame" x={x0 + s} y={y0} width={x1 - x0 - 2 * s} height={r} />
      <rect className="dg-frame" x={x0 + s} y={y1 - r} width={x1 - x0 - 2 * s} height={r} />
      <Note x={(x0 + x1) / 2} y={(y0 + y1) / 2 + 3} anchor="middle">opening</Note>
      <DimH x1={x0} x2={x0 + s} y={y1 + 8} label={`stile ${fr(d.frameStileWidth)}`} />
      <DimV y1={y0} y2={y0 + r} x={x1 + 6} label={`rail ${fr(d.frameRailWidth)}`} />
      <rect className="dg-frame" x={226} y={40} width={th} height={40} />
      <DimH x1={226} x2={226 + th} y={34} label={fr(d.frameThickness)} />
      <Note x={226 + th / 2} y={94} anchor="middle">end-on</Note>
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Frameless corner clearance
// ---------------------------------------------------------------------------

export function CornerClearanceDiagram({ d }: { d: Spec }) {
  const k = 18;
  const w = px(d.cornerFrameWidth, k, 3, 48);
  const lap = Math.min(w, px(d.cornerFrameOverlay, k, 0, 48));
  const showing = Math.max(0, d.cornerFrameWidth - d.cornerFrameOverlay);
  const c = 130; // where the corner stile meets the return stile
  const y0 = 30;
  const y1 = 96;
  return (
    <Diagram
      id="cornerClearance"
      title={`Corner stile ${fr(d.cornerFrameWidth)}, fronts lap ${fr(d.cornerFrameOverlay)}, ${fr(2 * showing)} clear between fronts`}
      caption={`Face-on view of where the 45° corner door meets the next front. Each stile shows ${fr(showing)}, so ${fr(2 * showing)} of clearance between the two fronts.`}
    >
      <rect className="dg-frame" x={c - w} y={y0} width={w} height={y1 - y0} />
      <rect className="dg-frame" x={c} y={y0} width={w} height={y1 - y0} />
      <rect className="dg-hi" x={20} y={y0 + 4} width={c - w + lap - 20} height={y1 - y0 - 8} />
      <rect className="dg-hi" x={c + w - lap} y={y0 + 4} width={240 - (c + w - lap)} height={y1 - y0 - 8} />
      <Note x={(20 + c - w + lap) / 2} y={y0 + 37} anchor="middle">corner door</Note>
      <Note x={(c + w - lap + 240) / 2} y={y0 + 37} anchor="middle">next front</Note>
      <DimH x1={c - w} x2={c} y={20} label={`stile ${fr(d.cornerFrameWidth)}`} />
      <DimH x1={c - w + lap} x2={c + w - lap} y={y1 + 10} label={`clear ${fr(2 * showing)}`} />
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Face frame overhang
// ---------------------------------------------------------------------------

export function FrameOverhangDiagram({ d }: { d: Spec }) {
  const oh = px(d.frameOverhang, 24, 0, 18);
  const t = 10;
  const frameY = 76;
  const W = 96;
  const leftX = 28;
  const rightX = leftX + W;
  return (
    <Diagram
      id="frameOverhang"
      title={`Two face frame cabinets from above, frame ${fr(d.frameOverhang)} past each box`}
      caption={`Seen from above. The frames butt tight; each box stops ${fr(d.frameOverhang)} short, leaving room to shim and scribe.`}
    >
      {[leftX, rightX].map((x, i) => (
        <g key={i}>
          <rect className="dg-box" x={x + (i === 0 ? 0 : oh)} y={20} width={t} height={frameY - 20} />
          <rect className="dg-box" x={x + W - t - (i === 0 ? oh : 0)} y={20} width={t} height={frameY - 20} />
          <rect className="dg-hi" x={x} y={frameY} width={W} height={10} />
        </g>
      ))}
      <DimH x1={rightX - oh} x2={rightX} y={frameY + 22} label={`overhang ${fr(d.frameOverhang)}`} />
      <Note x={8} y={14}>Seen from above</Note>
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Toe kick
// ---------------------------------------------------------------------------

export function ToeKickDiagram({ d }: { d: Spec }) {
  const k = 3; // a 24" deep base at 3 units per inch
  const depth = 24 * k;
  const height = 34.5 * k;
  const floor = 112;
  const x0 = 60;
  const kickH = px(d.toeKickHeight, k, 3, 40);
  const kickD = px(d.toeKickDepth, k, 2, 30);
  const front = x0 + depth;
  const top = floor - Math.min(height, 104);
  const kickFill =
    d.toeKickFinish === 'painted' ? d.toeKickPaintColor : d.toeKickFinish === 'face' ? 'var(--accent-soft)' : 'var(--draw-kick)';
  const finish =
    d.toeKickFinish === 'painted' ? 'painted out' : d.toeKickFinish === 'face' ? 'cut from the door material' : 'cut from the carcass sheet';
  return (
    <Diagram
      id="toeKick"
      title={`Toe kick ${fr(d.toeKickHeight)} high, set back ${fr(d.toeKickDepth)}, ${finish}`}
      caption={`Side view of a base cabinet. The kick face is ${finish}.`}
    >
      <line className="dg-floor" x1={20} y1={floor} x2={240} y2={floor} />
      <path
        className="dg-box"
        d={`M${x0},${top} H${front} V${floor - kickH} H${front - kickD} V${floor} H${x0} Z`}
      />
      <rect x={front - kickD - 3} y={floor - kickH} width={3} height={kickH} style={{ fill: kickFill, stroke: 'var(--accent)' }} />
      <DimV y1={floor - kickH} y2={floor} x={front + 8} label={`height ${fr(d.toeKickHeight)}`} />
      <DimH x1={front - kickD} x2={front} y={floor - kickH - 6} label={`setback ${fr(d.toeKickDepth)}`} />
      <Note x={x0 + 6} y={top + 14}>side panel</Note>
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Back style
// ---------------------------------------------------------------------------

export function BackStyleDiagram({ backStyle, depth }: { backStyle: Spec['backStyle']; depth: number }) {
  // Plan view of the left rear corner, wall at the top.
  const k = 24;
  const t = 18; // 3/4" side
  const bt = 8; // 1/4" back, drawn a touch heavy to be seen
  const jd = Math.min(t - 3, px(depth, k, 3));
  const sideX = 70;
  const wallY = 16;
  const rear = wallY + 6;
  const lip = backStyle === 'dadoed' ? 8 : 0;
  const joined = backStyle === 'rabbeted' || backStyle === 'dadoed';
  const backY = backStyle === 'applied' ? rear : rear + lip;
  const sideTop = backStyle === 'applied' ? rear + bt : rear;
  const inner = sideX + t;
  const backX0 = backStyle === 'applied' ? sideX : joined ? inner - jd : inner;
  const title =
    backStyle === 'none'
      ? 'No back panel'
      : backStyle === 'applied'
        ? 'Back applied over the rear edges of the sides, seen from above'
        : `Back ${backStyle} ${fr(depth)} into the side, seen from above`;
  const caption: Record<Spec['backStyle'], string> = {
    rabbeted: `A ${fr(depth)} rabbet in the back edge of each side takes the back, which squares and stiffens the box.`,
    dadoed: `A ${fr(depth)} groove near the back edge of each side takes the back, hidden from the rear.`,
    applied: 'The back is glued and nailed over the rear edges. The sides are shortened by its thickness.',
    none: 'No back: the box is open to the wall, and needs another way to stay square.',
  };
  return (
    <Diagram id="backStyle" title={title} caption={caption[backStyle]}>
      <rect className="dg-wall" x={20} y={wallY - 4} width={220} height={4} />
      <Note x={238} y={wallY - 6} anchor="end">wall</Note>
      {joined ? (
        <path
            className="dg-box"
            d={
              lip
                ? `M${sideX},${sideTop} H${inner} V${backY} H${inner - jd} V${backY + bt} H${inner} V100 H${sideX} Z`
                : `M${sideX},${sideTop} H${inner - jd} V${backY + bt} H${inner} V100 H${sideX} Z`
            }
          />
      ) : (
        <rect className="dg-box" x={sideX} y={sideTop} width={t} height={100 - sideTop} />
      )}
      {backStyle !== 'none' && (
        <rect className="dg-hi" x={backX0} y={backY} width={236 - backX0} height={bt} />
      )}
      <Note x={sideX - 4} y={70} anchor="end">side</Note>
      {backStyle !== 'none' && <Note x={180} y={backY + bt + 12}>back</Note>}
      {joined && <DimH x1={inner - jd} x2={inner} y={backY + bt + 12} label={`depth ${fr(depth)}`} />}
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Deck, top and fixed shelves
// ---------------------------------------------------------------------------

export function CarcassJoineryDiagram({ joinery, depth }: { joinery: Spec['carcassJoinery']; depth: number }) {
  // Section through the side and the deck, looking at the front.
  const t = 18;
  const sideX = 60;
  const inner = sideX + t;
  const deckY = 56;
  const dd = joinery === 'dado' ? Math.min(t - 3, px(depth, 24, 3)) : 0;
  return (
    <Diagram
      id="carcassJoinery"
      title={joinery === 'dado' ? `Deck housed in a ${fr(depth)} dado in the side` : 'Deck butted to the side and fastened through'}
      caption={
        joinery === 'dado'
          ? `Housed: the deck, top and fixed shelves sit ${fr(depth)} into grooves, so each is cut ${fr(2 * depth)} longer than the inside width.`
          : 'Butt jointed: the deck, top and fixed shelves are cut to the inside width and screwed through the side.'
      }
    >
      <path
        className="dg-box"
        d={
          dd
            ? `M${sideX},12 H${inner} V${deckY} H${inner - dd} V${deckY + t} H${inner} V108 H${sideX} Z`
            : `M${sideX},12 H${inner} V108 H${sideX} Z`
        }
      />
      <rect className="dg-hi" x={inner - dd} y={deckY} width={236 - inner + dd} height={t} />
      {joinery === 'butt' && (
        <line className="dg-screw" x1={sideX - 6} y1={deckY + t / 2} x2={inner + 22} y2={deckY + t / 2} />
      )}
      <Note x={sideX - 4} y={34} anchor="end">side</Note>
      <Note x={170} y={deckY + t / 2 + 3}>deck</Note>
      {dd > 0 && <DimH x1={inner - dd} x2={inner} y={deckY - 8} label={`dado ${fr(depth)}`} />}
      {joinery === 'butt' && <Note x={sideX - 8} y={deckY + t / 2 + 3} anchor="end">screw</Note>}
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Drawer bottom and panel grooves
// ---------------------------------------------------------------------------

export function GroovesDiagram({ d }: { d: Spec }) {
  const k = 20;
  // Left: drawer box side in section with the bottom in its groove.
  const sx = 36;
  const st = 12;
  const g = Math.min(st - 2, px(d.drawerBottomGroove, k, 2));
  const by = 84;
  const bt = 6;
  // Right: a door stile in section with the field in its groove.
  const px0 = 150;
  const pt = 16;
  const pg = px(d.panelGroove, k, 3, 20);
  const pf = px(d.panelFloat, k, 1.5, 10);
  // The field stops short of the bottom of its groove by the float.
  const fieldEnd = px0 + pt - pg + pf;
  return (
    <Diagram
      id="grooves"
      title={`Drawer bottom groove ${fr(d.drawerBottomGroove)}; panel groove ${fr(d.panelGroove)} with ${fr(d.panelFloat)} float`}
      caption={`Left: the drawer bottom sits ${fr(d.drawerBottomGroove)} into the sides all round. Right: a door field sits in a ${fr(d.panelGroove)} groove with ${fr(d.panelFloat)} of room to move.`}
    >
      <path className="dg-box" d={`M${sx},20 H${sx + st} V${by} H${sx + st - g} V${by + bt} H${sx + st} V104 H${sx} Z`} />
      <rect className="dg-hi" x={sx + st - g} y={by} width={70} height={bt} />
      <Note x={sx + st + 6} y={by - 6}>drawer bottom</Note>
      <DimH x1={sx + st - g} x2={sx + st} y={by + bt + 12} label={fr(d.drawerBottomGroove)} />

      <rect className="dg-frame" x={px0} y={20} width={pt} height={84} />
      <rect className="dg-void" x={px0 + pt - pg} y={56} width={pg} height={6} />
      <rect className="dg-hi" x={fieldEnd} y={56} width={240 - fieldEnd} height={6} />
      <Note x={px0 - 4} y={34} anchor="end">stile</Note>
      <Note x={200} y={50} anchor="middle">field</Note>
      <DimH x1={px0 + pt - pg} x2={px0 + pt} y={78} label={`groove ${fr(d.panelGroove)}`} />
      <DimH x1={px0 + pt - pg} x2={fieldEnd} y={96} label={`float ${fr(d.panelFloat)}`} />
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Base cabinet top
// ---------------------------------------------------------------------------

export function BaseTopDiagram({ style, stretcherWidth }: { style: Spec['baseTopStyle']; stretcherWidth: number }) {
  // Top view of a 24" deep base, 4 units per inch.
  const k = 3.6;
  const x0 = 96;
  const x1 = 236;
  const y0 = 14;
  const y1 = y0 + 24 * k;
  const t = 6;
  const sw = px(stretcherWidth, k, 3, (y1 - y0) / 2 - 4);
  return (
    <Diagram
      id="baseTop"
      title={style === 'stretchers' ? `Base cabinet top: front and rear stretchers ${fr(stretcherWidth)} wide` : 'Base cabinet top: full top panel'}
      caption={
        style === 'stretchers'
          ? `Seen from above. The front ${fr(stretcherWidth)} stretcher lies flat; the rear one stands on edge against the back, so from above you see only its edge. The countertop screws up through them.`
          : 'Seen from above. A full panel closes the top. Stiffer, but it uses more sheet under a countertop.'
      }
    >
      <rect className="dg-box" x={x0} y={y0} width={t} height={y1 - y0} />
      <rect className="dg-box" x={x1 - t} y={y0} width={t} height={y1 - y0} />
      <rect className="dg-back" x={x0} y={y0} width={x1 - x0} height={3} />
      {style === 'stretchers' ? (
        <>
          <rect className="dg-hi" x={x0 + t} y={y0 + 3} width={x1 - x0 - 2 * t} height={t / 2 + 1} />
          <Note x={(x0 + x1) / 2} y={y0 + 18} anchor="middle">rear stretcher, on edge</Note>
          <rect className="dg-hi" x={x0 + t} y={y1 - sw} width={x1 - x0 - 2 * t} height={sw} />
          <Note x={(x0 + x1) / 2} y={(y0 + y1) / 2 + 3} anchor="middle">open</Note>
          <DimV y1={y1 - sw} y2={y1} x={x0 - 6} label={`stretcher ${fr(stretcherWidth)}`} left />
        </>
      ) : (
        <rect className="dg-hi" x={x0 + t} y={y0 + 3} width={x1 - x0 - 2 * t} height={y1 - y0 - 3} />
      )}
      <Note x={(x0 + x1) / 2} y={y1 + 12} anchor="middle">front</Note>
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Shelves
// ---------------------------------------------------------------------------

export function ShelvesDiagram({ d }: { d: Spec }) {
  const x0 = 96;
  const x1 = 236;
  const y0 = 14;
  const y1 = 96;
  const t = 8;
  const setback = px(d.shelfSetback, 16, 2, 30);
  const side = px(d.shelfSideClearance / 2, 40, 1.5, 14);
  return (
    <Diagram
      id="shelves"
      title={`Adjustable shelf set back ${fr(d.shelfSetback)}, ${fr(d.shelfSideClearance)} total side clearance`}
      caption={`Seen from above. The shelf stops ${fr(d.shelfSetback)} short of the front and is ${fr(d.shelfSideClearance)} narrower than the inside, so it drops onto its pins.`}
    >
      <rect className="dg-box" x={x0} y={y0} width={t} height={y1 - y0} />
      <rect className="dg-box" x={x1 - t} y={y0} width={t} height={y1 - y0} />
      <rect className="dg-back" x={x0} y={y0} width={x1 - x0} height={3} />
      <rect className="dg-hi" x={x0 + t + side} y={y0 + 4} width={x1 - x0 - 2 * t - 2 * side} height={y1 - y0 - 4 - setback} />
      <line className="dg-dashed-line" x1={x0} y1={y1} x2={x1} y2={y1} />
      <Note x={(x0 + x1) / 2} y={y1 + 12} anchor="middle">front edge</Note>
      <DimV y1={y1 - setback} y2={y1} x={x0 - 6} label={`setback ${fr(d.shelfSetback)}`} left />
      <DimH x1={x0 + t} x2={x0 + t + side} y={y0 + 30} label={`${fr(d.shelfSideClearance / 2)} a side`} />
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Drawer boxes
// ---------------------------------------------------------------------------

export function DrawerBoxDiagram({ d }: { d: Spec }) {
  // Left: front view of the opening and box. Right: side view.
  const k = 24;
  const slide = px(d.drawerSlideClearance, k, 3, 20);
  const ox0 = 14;
  const ox1 = 116;
  const oy0 = 26;
  const oy1 = 86;
  const t = 6;
  // Side view: front 6" high, box shorter by the height reduction, shorter in
  // depth by the depth reduction.
  const kk = 5;
  const fx = 128;
  const fy0 = 30;
  const fh = 60;
  const bh = Math.max(10, fh - 4 - px(d.drawerBoxHeightReduction, kk * 2, 2, 40));
  const fullDepth = 76;
  const bd = Math.max(20, fullDepth - px(d.drawerBoxDepthReduction, kk, 2, 70));
  return (
    <Diagram
      id="drawerBox"
      title={`Drawer box: ${fr(d.drawerSlideClearance)} slide space a side, ${fr(d.drawerBoxDepthReduction)} shorter than the cabinet, ${fr(d.drawerBoxHeightReduction)} lower than the front`}
      caption={`Left, face on: ${fr(d.drawerSlideClearance)} each side for the slides. Right, from the side: the box is ${fr(d.drawerBoxDepthReduction)} shallower than the cabinet and ${fr(d.drawerBoxHeightReduction)} lower than its front.`}
    >
      <rect className="dg-box" x={ox0} y={oy0 - 10} width={t} height={oy1 - oy0 + 20} />
      <rect className="dg-box" x={ox1 - t} y={oy0 - 10} width={t} height={oy1 - oy0 + 20} />
      <rect className="dg-hi" x={ox0 + t + slide} y={oy0} width={ox1 - ox0 - 2 * t - 2 * slide} height={oy1 - oy0} />
      <DimH x1={ox0 + t} x2={ox0 + t + slide} y={oy1 + 16} label={`slide ${fr(d.drawerSlideClearance)}`} />
      <Note x={(ox0 + ox1) / 2} y={10} anchor="middle">face on</Note>
      <Note x={fx} y={24}>from the side</Note>
      <DimV y1={fy0} y2={fy0 + fh - 4 - bh} x={fx + 6 + bd + 5} label={`${fr(d.drawerBoxHeightReduction)} lower`} />

      <rect className="dg-face" x={fx} y={fy0} width={6} height={fh} />
      <rect className="dg-hi" x={fx + 6} y={fy0 + fh - 4 - bh} width={bd} height={bh} />
      <line className="dg-dashed-line" x1={fx + 6 + fullDepth} y1={14} x2={fx + 6 + fullDepth} y2={104} />
      <DimH x1={fx + 6 + bd} x2={fx + 6 + fullDepth} y={fy0 + fh + 14} label={fr(d.drawerBoxDepthReduction)} />
      <Note x={fx + 6 + fullDepth} y={12} anchor="end">back of cabinet</Note>
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Corner filler
// ---------------------------------------------------------------------------

export function CornerFillerDiagram({ d }: { d: Spec }) {
  const k = 4;
  const f = px(d.cornerFillerWidth, k, 0, 40);
  const wall = 14;
  const depth = 44;
  return (
    <Diagram
      id="cornerFiller"
      title={`Corner filler ${fr(d.cornerFillerWidth)} wide where two runs meet`}
      caption={
        d.cornerFillerWidth > 0
          ? `Seen from above. A ${fr(d.cornerFillerWidth)} filler holds the returning run off the corner so the doors clear each other.`
          : 'No filler: the runs butt straight into the corner. Fine for face frames, risky for frameless doors.'
      }
    >
      <rect className="dg-wall" x={wall - 4} y={10} width={4} height={106} />
      <rect className="dg-wall" x={wall - 4} y={10} width={232} height={4} />
      {/* Back wall run, from the corner along the top wall, doors on its face. */}
      <rect className="dg-box" x={wall} y={14} width={240 - wall} height={depth} />
      <rect className="dg-face" x={wall + depth + f} y={14 + depth} width={240 - wall - depth - f} height={3} />
      {/* The returning run along the left wall, held off by the filler. */}
      {f > 0 && <rect className="dg-hi" x={wall} y={14 + depth} width={depth} height={f} />}
      <rect className="dg-box" x={wall} y={14 + depth + f} width={depth} height={116 - 14 - depth - f} />
      <rect className="dg-face" x={wall + depth} y={14 + depth + f} width={3} height={116 - 14 - depth - f} />
      <Note x={wall + depth + 12} y={14 + depth / 2 + 3}>back wall run</Note>
      <Note x={wall + depth + 10} y={104}>returning run</Note>
      {f > 0 && <DimV y1={14 + depth} y2={14 + depth + f} x={wall + depth + 8} label={`filler ${fr(d.cornerFillerWidth)}`} />}
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Machining
// ---------------------------------------------------------------------------

export function MachiningDiagram({ d }: { d: Spec }) {
  const x0 = 20;
  const y0 = 12;
  const W = 220;
  const H = 96;
  const trim = px(d.sheetTrim, 16, 1.5, 14);
  const kerf = px(d.kerf, 32, 1.5, 10);
  const ix0 = x0 + trim;
  const iy0 = y0 + trim;
  const iW = W - 2 * trim;
  const iH = H - 2 * trim;
  const p1 = iW * 0.55;
  return (
    <Diagram
      id="machining"
      title={`Sheet layout: ${fr(d.sheetTrim)} trimmed off each edge, ${fr(d.kerf)} saw kerf between parts`}
      caption={`A sheet loses ${fr(d.sheetTrim)} at every edge to get a clean factory edge, and each cut eats ${fr(d.kerf)} of blade.`}
    >
      <rect className="dg-sheet" x={x0} y={y0} width={W} height={H} />
      <rect className="dg-hi" x={ix0} y={iy0} width={p1} height={iH} />
      <rect className="dg-hi" x={ix0 + p1 + kerf} y={iy0} width={iW - p1 - kerf} height={iH * 0.5} />
      <rect className="dg-hi" x={ix0 + p1 + kerf} y={iy0 + iH * 0.5 + kerf} width={iW - p1 - kerf} height={iH * 0.5 - kerf} />
      <DimH x1={ix0 + p1} x2={ix0 + p1 + kerf} y={y0 + H + 10} label={`kerf ${fr(d.kerf)}`} />
      <DimH x1={x0} x2={ix0} y={y0 + H + 10} label={`trim ${fr(d.sheetTrim)}`} />
    </Diagram>
  );
}

// ---------------------------------------------------------------------------
// Corner squaring blocks
// ---------------------------------------------------------------------------

export function CornerBlocksDiagram({
  on,
  rip,
  gap,
  stretcherWidth,
  backStyle,
}: {
  on: boolean;
  rip: number;
  gap: number;
  stretcherWidth: number;
  backStyle: Spec['backStyle'];
}) {
  // Seen from above, front at the bottom: the two sides, the front stretcher
  // lying flat, the rear one standing on edge against the back, and a brace
  // laid flat across each corner.
  const k = 5;
  const t = 6;
  const leftX = 40;
  const rightX = 220;
  const back = 14;
  const front = 112;
  const st = px(stretcherWidth, k, 8, 26);
  const g = gap > 0 ? px(gap, k, 5, 24) : 0;
  const reach = g + px(rip * Math.SQRT2, k, 10, 40);
  const li = leftX + t;
  const ri = rightX - t;
  const frontEdge = front - st; // back edge of the front stretcher
  const rearEdge = back + t; // front face of the rear stretcher
  // A brace across the corner at (x, y), running in along x by dx and along
  // y by dy, stopping g short of the corner.
  const brace = (x: number, y: number, dx: number, dy: number) =>
    `M${x + dx * g},${y} L${x + dx * reach},${y} L${x},${y + dy * reach} L${x},${y + dy * g} Z`;
  const squared = backStyle === 'rabbeted' || backStyle === 'dadoed';
  const cls = on ? 'dg-hi' : 'dg-dashed';
  return (
    <Diagram
      id="cornerBlocks"
      height={128}
      title={
        on
          ? `Squaring blocks from a ${fr(rip)} rip across each top corner, ${fr(gap)} corner hole`
          : 'No corner squaring blocks'
      }
      caption={
        on
          ? `Seen from above, front at the bottom. Each block is a ${fr(rip)} rip with both ends cut at 45°, laid flat across a top corner against the stretcher and the side: four a base cabinet. It stops ${fr(gap)} short of the corner, leaving a hole for an install screw. Wall cabinets get none.`
          : `Off. ${squared ? 'The back is let into the sides, which squares the box without blocks.' : 'Worth turning on for a butt-jointed box with an applied back or none.'}`
      }
    >
      <rect className="dg-box" x={leftX} y={back} width={t} height={front - back} />
      <rect className="dg-box" x={rightX - t} y={back} width={t} height={front - back} />
      <rect className="dg-box" x={li} y={frontEdge} width={ri - li} height={st} />
      <rect className="dg-box" x={li} y={back} width={ri - li} height={t} />
      <Note x={(li + ri) / 2} y={front + 10} anchor="middle">{`front stretcher ${fr(stretcherWidth)}, flat`}</Note>
      <Note x={(li + ri) / 2} y={back - 3} anchor="middle">rear stretcher, on edge</Note>
      <Note x={leftX - 4} y={(back + front) / 2} anchor="end">side</Note>
      <path className={cls} d={brace(li, frontEdge, 1, -1)} />
      <path className={cls} d={brace(ri, frontEdge, -1, -1)} />
      <path className={cls} d={brace(li, rearEdge, 1, 1)} />
      <path className={cls} d={brace(ri, rearEdge, -1, 1)} />
      {on && g > 0 && (
        <>
          <line className="dg-leader" x1={ri - g / 2 - 1} y1={frontEdge - g / 2 - 1} x2={ri - reach - 6} y2={frontEdge - reach + 2} />
          <text className="dg-callout" x={ri - reach - 8} y={frontEdge - reach} textAnchor="end">{`screw hole ${fr(gap)}`}</text>
        </>
      )}
      {on && (
        <Note x={(li + ri) / 2} y={(back + front) / 2 + 3} anchor="middle">{`${fr(rip)} rip, ends at 45°`}</Note>
      )}
    </Diagram>
  );
}
