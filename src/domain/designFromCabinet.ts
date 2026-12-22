import type { Axis, Cabinet, CustomPart, CustomPartKind, MaterialSlot, Project } from './types';
import { buildCabinetGeometry, type Box3D } from './geometry';
import { makePart, matchStockThickness } from './customDesign';
import { cornerBlockShape, specFor } from './partsGenerator';

/**
 * Break a recipe cabinet into hand-editable parts, so a design can start from
 * the closest cabinet in the library rather than from nothing.
 *
 * Built from the same drawing the 3D view shows, so what you get is what you
 * were looking at. Joinery allowances (a shelf cut long to sit in a dado) are
 * not part of a drawn box, so the parts come out at their visible size.
 */
export interface DesignFromCabinet {
  parts: CustomPart[];
  /** Pieces that could not be carried over, by name. */
  skipped: string[];
}

function kindFor(b: Box3D): CustomPartKind | null {
  const label = (b.label ?? '').toLowerCase();
  switch (b.role) {
    case 'box':
      if (label.includes('wall oven') || label.includes('bar wall')) return null;
      if (label.includes('deck') || label.includes('bottom')) return 'bottom';
      if (label.startsWith('top') || label.includes('header')) return 'top';
      return 'side';
    case 'back':
      return 'back';
    case 'shelf':
      return 'shelf';
    case 'kick':
      return 'toeKick';
    case 'stretcher':
      return 'stretcher';
    case 'frame':
      if (label.includes('end panel') || label.includes('bar panel') || label.includes('blind panel')) return 'finishedPanel';
      if (label.includes('rail')) return 'faceFrameRail';
      return 'faceFrameStile';
    case 'door':
      return 'door';
    case 'drawerFront':
      return 'drawerFront';
    case 'filler':
      return 'filler';
    case 'block':
      return 'block';
    default:
      return null;
  }
}

function slotFor(kind: CustomPartKind, kickFace: boolean): MaterialSlot {
  if (kind === 'back') return 'back';
  if (kind === 'toeKick') return kickFace ? 'face' : 'box';
  if (['door', 'drawerFront', 'faceFrameStile', 'faceFrameRail', 'filler', 'finishedPanel'].includes(kind)) return 'face';
  return 'box';
}

function grainFor(w: number, h: number, d: number): Axis {
  const thin = Math.min(w, h, d);
  if (h !== thin) return 'y';
  return w >= d ? 'x' : 'z';
}

/** A front's box: the drawn one's size, or none for a false front. */
function drawerBoxFields(
  front: Box3D,
  drawn: Map<number, { width: number; height: number; depth: number }>,
): Partial<CustomPart> {
  const box = front.drawer !== undefined ? drawn.get(front.drawer) : undefined;
  if (!box) return { drawerBox: false };
  return { drawerBox: true, boxWidth: box.width, boxHeight: box.height, boxDepth: box.depth };
}

export function designFromCabinet(
  cabinet: Cabinet,
  project: Pick<Project, 'defaults' | 'materials'> & Partial<Pick<Project, 'crown' | 'view' | 'cabinets'>>,
): DesignFromCabinet {
  if (cabinet.design) return { parts: cabinet.design.parts.map((p) => ({ ...p })), skipped: [] };
  const spec = specFor(cabinet, project.defaults);
  const yBase = cabinet.mountHeight ?? (cabinet.type === 'wall' ? 54 : 0);
  const boxes = buildCabinetGeometry({ ...cabinet, design: undefined }, project, { showDoors: true });
  const parts: CustomPart[] = [];
  const skipped: string[] = [];
  const toeLegs: Box3D[] = [];

  /*
   * A drawer box is not a part of its own in a design: the front carries it,
   * and the cut list builds the box from the front. So the drawn box is read
   * for its size and handed to its front, keeping the same box.
   */
  const drawnBoxes = new Map<number, { width: number; height: number; depth: number }>();
  const sidesOf = new Map<number, Box3D[]>();
  for (const b of boxes) {
    if (b.role !== 'drawerBox' || b.drawer === undefined || !(b.label ?? '').endsWith('box side')) continue;
    sidesOf.set(b.drawer, [...(sidesOf.get(b.drawer) ?? []), b]);
  }
  for (const [drawer, sides] of sidesOf) {
    const left = Math.min(...sides.map((b) => b.pos[0] - b.size[0] / 2));
    const right = Math.max(...sides.map((b) => b.pos[0] + b.size[0] / 2));
    drawnBoxes.set(drawer, { width: right - left, height: sides[0].size[1], depth: sides[0].size[2] });
  }

  for (const b of boxes) {
    if (b.role === 'groove' || b.role === 'crown' || b.role === 'drawerBox') continue;
    const kind = kindFor(b);
    if (!kind) {
      skipped.push(b.label ?? b.role);
      continue;
    }
    // A squaring block comes over as a brace part, its box the brace's
    // outline, so it keeps its 45° shape and its screw hole.
    if (kind === 'block' && b.polygon) {
      const xs = b.polygon.map((p) => p[0]);
      const zs = b.polygon.map((p) => p[1]);
      const x0 = Math.min(...xs);
      const z0 = Math.min(...zs);
      parts.push(
        makePart('block', {
          name: b.label || undefined,
          x: x0,
          y: b.pos[1] - yBase - b.size[1] / 2,
          z: z0,
          w: Math.max(...xs) - x0,
          h: b.size[1],
          d: Math.max(...zs) - z0,
          slot: 'box',
          grain: 'none',
          braceGap: cornerBlockShape(spec).gap,
        }),
      );
      continue;
    }
    // Other shaped and angled pieces only exist on corner cabinets.
    if (b.polygon || b.rotY) {
      skipped.push(b.label ?? b.role);
      continue;
    }
    if ((b.label ?? '').toLowerCase().includes('toe leg')) {
      toeLegs.push(b);
      continue;
    }
    const [w, h, d] = b.size;
    parts.push(
      makePart(kind, {
        name: b.label || undefined,
        x: b.pos[0] - w / 2,
        y: b.pos[1] - yBase - h / 2,
        z: b.pos[2] - d / 2,
        w,
        h,
        d,
        slot: slotFor(kind, spec.toeKickFinish === 'face'),
        grain: grainFor(w, h, d),
        ...(kind === 'door' ? { hinge: b.pos[0] < cabinet.width / 2 ? ('left' as const) : ('right' as const) } : {}),
        ...(kind === 'drawerFront' ? drawerBoxFields(b, drawnBoxes) : {}),
      }),
    );
  }

  /*
   * A notched side is drawn as the side plus a short leg under it. It is one
   * panel at the saw, so the leg is folded back into the side above it. The
   * toe notch itself is worked out from the toe kick that crosses the side, so
   * it shows in the drawings and lands on the cut list.
   */
  for (const leg of toeLegs) {
    const x0 = leg.pos[0] - leg.size[0] / 2;
    const side = parts.find((p) => p.kind === 'side' && Math.abs(p.x - x0) < 0.01 && Math.abs(p.w - leg.size[0]) < 0.01);
    if (!side) continue;
    const legBottom = leg.pos[1] - yBase - leg.size[1] / 2;
    side.h += side.y - legBottom;
    side.y = legBottom;
  }

  /*
   * Each part at the thickness the cut list cuts it at: its material's, or the
   * face frame thickness for frame pieces. The drawing already uses these, so
   * this only steps in where the two could part ways.
   */
  const fitted = matchStockThickness({ ...cabinet, design: { parts } }, project, spec).parts;
  parts.splice(0, parts.length, ...fitted);

  // Keep names unique so the parts list reads clearly.
  const seen = new Map<string, number>();
  for (const p of parts) {
    const n = (seen.get(p.name) ?? 0) + 1;
    seen.set(p.name, n);
    if (n > 1) p.name = `${p.name} ${n}`;
  }
  const firsts = [...seen.entries()].filter(([, n]) => n > 1).map(([name]) => name);
  for (const name of firsts) {
    const first = parts.find((p) => p.name === name);
    if (first) first.name = `${name} 1`;
  }
  return { parts, skipped };
}
