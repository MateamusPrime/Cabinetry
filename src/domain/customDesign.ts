import type {
  Axis,
  Cabinet,
  CabinetType,
  ConstructionSpec,
  CornerNotch,
  CustomDesign,
  CustomPart,
  CustomPartKind,
  EdgeFlags,
  MaterialSlot,
  Part,
  PartCategory,
  Project,
} from './types';
import { findMaterial, materialThickness } from './materials';
import { formatFrac, snap32 } from './units';
import { cornerWords, faceAxes } from './notches';

/**
 * Cabinets designed part by part.
 *
 * A designed cabinet keeps its type, size and place in a run like any other,
 * but its parts are drawn by hand instead of worked out from the recipe. This
 * module turns those parts into cut-list parts and answers the questions the
 * rest of the app asks of a cabinet (how many doors, how many drawers), so the
 * cut list, the cut diagrams, the DXF and the estimate treat it the same way.
 */

export const AXES: Axis[] = ['x', 'y', 'z'];
const SIZE_OF: Record<Axis, 'w' | 'h' | 'd'> = { x: 'w', y: 'h', z: 'd' };
const POS_OF: Record<Axis, 'x' | 'y' | 'z'> = { x: 'x', y: 'y', z: 'z' };

/** Smallest size a part may have, so a slip of the mouse cannot make it vanish. */
export const MIN_PART_SIZE = 1 / 16;

export const sizeAlong = (p: CustomPart, a: Axis) => p[SIZE_OF[a]];
export const posAlong = (p: CustomPart, a: Axis) => p[POS_OF[a]];

/**
 * A squaring brace's outline in plan ([x, z] points), filling the part's box.
 * The open corner is the one nearest the cabinet's side and its back or front,
 * so a brace mirrored or moved to another corner turns to suit.
 */
export function bracePolygon(p: CustomPart, cabinet: Pick<Cabinet, 'width' | 'depth'>): [number, number][] {
  const gap = Math.max(0, p.braceGap ?? 0);
  const reach = Math.max(gap + 1 / 8, Math.min(p.w, p.d));
  const atLeft = p.x + p.w / 2 < cabinet.width / 2;
  const atBack = p.z + p.d / 2 < cabinet.depth / 2;
  const x = atLeft ? p.x : p.x + p.w;
  const z = atBack ? p.z : p.z + p.d;
  const dx = atLeft ? 1 : -1;
  const dz = atBack ? 1 : -1;
  return [
    [x + dx * gap, z],
    [x + dx * reach, z],
    [x, z + dz * reach],
    [x, z + dz * gap],
  ];
}

/** Rip width and long edge of a squaring brace part, for the cut list. */
export function braceCut(p: CustomPart): { rip: number; longEdge: number } {
  const gap = Math.max(0, p.braceGap ?? 0);
  const reach = Math.min(p.w, p.d);
  return { rip: Math.max(0.5, (reach - gap) / Math.SQRT2), longEdge: reach * Math.SQRT2 };
}

/** The usual squaring brace: a 4" rip with a 2" screw hole. */
export const DEFAULT_BRACE = { rip: 4, gap: 2 };
const braceReach = (b: { rip: number; gap: number }) => b.gap + b.rip * Math.SQRT2;

const newId = () => `cp${Math.random().toString(36).slice(2, 9)}`;

export interface KindInfo {
  label: string;
  category: PartCategory;
  slot: MaterialSlot;
  /** What the 3D drawing calls it, which sets its shading. */
  role: 'box' | 'back' | 'shelf' | 'kick' | 'frame' | 'door' | 'drawerFront' | 'stretcher' | 'filler' | 'block';
  edges: CustomPart['edges'];
}

/** Every kind of part the designer can add, in the order the add menu lists them. */
export const PART_KINDS: Record<CustomPartKind, KindInfo> = {
  side: { label: 'Side', category: 'side', slot: 'box', role: 'box', edges: 'front' },
  bottom: { label: 'Bottom', category: 'bottom', slot: 'box', role: 'box', edges: 'front' },
  top: { label: 'Top', category: 'top', slot: 'box', role: 'box', edges: 'front' },
  shelf: { label: 'Shelf', category: 'shelf', slot: 'box', role: 'shelf', edges: 'front' },
  divider: { label: 'Divider', category: 'side', slot: 'box', role: 'box', edges: 'front' },
  back: { label: 'Back', category: 'back', slot: 'back', role: 'back', edges: 'none' },
  stretcher: { label: 'Stretcher', category: 'stretcher', slot: 'box', role: 'stretcher', edges: 'none' },
  nailer: { label: 'Nailer', category: 'nailer', slot: 'box', role: 'stretcher', edges: 'none' },
  toeKick: { label: 'Toe kick', category: 'toeKick', slot: 'box', role: 'kick', edges: 'none' },
  door: { label: 'Door', category: 'door', slot: 'face', role: 'door', edges: 'all' },
  drawerFront: { label: 'Drawer front', category: 'drawerFront', slot: 'face', role: 'drawerFront', edges: 'all' },
  faceFrameStile: { label: 'Frame stile', category: 'faceFrameStile', slot: 'face', role: 'frame', edges: 'none' },
  faceFrameRail: { label: 'Frame rail', category: 'faceFrameRail', slot: 'face', role: 'frame', edges: 'none' },
  filler: { label: 'Filler', category: 'filler', slot: 'face', role: 'filler', edges: 'front' },
  finishedPanel: { label: 'Finished panel', category: 'finishedPanel', slot: 'face', role: 'filler', edges: 'all' },
  block: { label: 'Block', category: 'cornerBlock', slot: 'box', role: 'block', edges: 'none' },
};

export const PART_KIND_ORDER = Object.keys(PART_KINDS) as CustomPartKind[];

export const SLOT_LABEL: Record<MaterialSlot, string> = {
  box: 'Box material',
  face: 'Face material',
  back: 'Back material',
  drawerBox: 'Drawer box material',
};

/** The material id a part is cut from in this cabinet. */
export function partMaterialId(cabinet: Cabinet, part: CustomPart, project: Pick<Project, 'materials'>): string {
  if (part.materialId && findMaterial(project.materials, part.materialId)) return part.materialId;
  switch (part.slot) {
    case 'face':
      return cabinet.faceMaterialId;
    case 'back':
      return cabinet.backMaterialId;
    case 'drawerBox':
      return cabinet.drawerBoxMaterialId;
    default:
      return cabinet.boxMaterialId;
  }
}

/**
 * The thickness, length and width directions of a part. The thinnest size is
 * the stock; length follows the grain where one is set, otherwise the longer
 * of the other two.
 */
export function partAxes(p: CustomPart): { thick: Axis; length: Axis; width: Axis } {
  const sorted = [...AXES].sort((a, b) => sizeAlong(p, a) - sizeAlong(p, b));
  const thick = sorted[0];
  const rest = AXES.filter((a) => a !== thick);
  let length: Axis;
  if (p.grain !== 'none' && p.grain !== thick) length = p.grain;
  else length = sizeAlong(p, rest[0]) >= sizeAlong(p, rest[1]) ? rest[0] : rest[1];
  const width = rest.find((a) => a !== length)!;
  return { thick, length, width };
}

/**
 * Whether a cut-list part is a face frame piece planed to the shop's face frame
 * thickness. Frame stock is bought as rough S2S boards (13/16" for 4/4) and
 * planed down, so the frame is cut at Settings > Construction > Face frame
 * thickness rather than at the board's thickness. A frame piece cut from some
 * other material than the cabinet's face stock keeps that material's size.
 */
export function cutsAtFrameThickness(
  category: PartCategory,
  materialId: string,
  cabinet: Pick<Cabinet, 'faceMaterialId'>,
  spec: Pick<ConstructionSpec, 'construction'>,
): boolean {
  return materialId === cabinet.faceMaterialId && spec.construction === 'faceFrame' && category.startsWith('faceFrame');
}

/** How thick the cut list cuts a designed part: the thickness it should be drawn at. */
export function partStockThickness(
  cabinet: Cabinet,
  part: CustomPart,
  project: Pick<Project, 'materials'>,
  spec: Pick<ConstructionSpec, 'construction' | 'frameThickness'>,
): number {
  const materialId = partMaterialId(cabinet, part, project);
  const category = (PART_KINDS[part.kind] ?? PART_KINDS.side).category;
  return cutsAtFrameThickness(category, materialId, cabinet, spec)
    ? spec.frameThickness
    : materialThickness(project.materials, materialId);
}

/** Whether a part is drawn at a thickness the cut list will not cut it at. Blocks are exempt. */
export function thicknessMismatch(
  cabinet: Cabinet,
  part: CustomPart,
  project: Pick<Project, 'materials'>,
  spec: Pick<ConstructionSpec, 'construction' | 'frameThickness'>,
): { drawn: number; stock: number } | null {
  if (part.kind === 'block') return null;
  const stock = partStockThickness(cabinet, part, project, spec);
  const drawn = sizeAlong(part, partAxes(part).thick);
  return Math.abs(drawn - stock) > 1 / 32 ? { drawn, stock } : null;
}

/**
 * The part at a new thickness, keeping the face that shows. A part in the
 * front half of the cabinet keeps its front face (a face frame stays flush to
 * the front of the box); one in the back half keeps its back. Side to side and
 * up and down work the same way, keeping the outside face where it was.
 */
export function withThickness(
  part: CustomPart,
  thickness: number,
  cabinet: Pick<Cabinet, 'width' | 'height' | 'depth'>,
): CustomPart {
  const a = partAxes(part).thick;
  const size = sizeAlong(part, a);
  if (Math.abs(size - thickness) < 1e-9) return part;
  const pos = posAlong(part, a);
  const extent = a === 'x' ? cabinet.width : a === 'y' ? cabinet.height : cabinet.depth;
  const keepFar = pos + size / 2 > extent / 2;
  const next = keepFar ? pos + size - thickness : pos;
  return { ...part, [SIZE_OF[a]]: thickness, [POS_OF[a]]: next };
}

/**
 * Every part of a designed cabinet redrawn at the thickness the cut list cuts
 * it at. Parts already right come back unchanged. `changed` counts the rest.
 */
export function matchStockThickness(
  cabinet: Cabinet,
  project: Pick<Project, 'materials'>,
  spec: Pick<ConstructionSpec, 'construction' | 'frameThickness'>,
  parts: CustomPart[] = cabinet.design?.parts ?? [],
): { parts: CustomPart[]; changed: number } {
  let changed = 0;
  const out = parts.map((p) => {
    const off = thicknessMismatch(cabinet, p, project, spec);
    if (!off) return p;
    changed++;
    return withThickness(p, off.stock, cabinet);
  });
  return { parts: out, changed };
}

/** How many designed parts in the job are drawn at a thickness the cut list will not cut them at. */
export function countThicknessFixes(
  project: Pick<Project, 'materials' | 'cabinets'>,
  specOf: (c: Cabinet) => Pick<ConstructionSpec, 'construction' | 'frameThickness'>,
): number {
  return project.cabinets
    .filter((c) => c.design)
    .reduce((n, c) => n + matchStockThickness(c, project, specOf(c)).changed, 0);
}

/** Banding flags in the cut list's terms: front/back run along the width, left/right along the length. */
function bandFlags(p: CustomPart, length: Axis, width: Axis): EdgeFlags {
  if (p.edges === 'all') return { front: true, back: true, left: true, right: true };
  if (p.edges === 'none') return { front: false, back: false, left: false, right: false };
  // The edge that faces the room spans whichever cut direction is not z.
  const facing = length === 'z' ? width : width === 'z' ? length : null;
  if (!facing) return { front: true, back: false, left: false, right: false };
  return facing === length
    ? { front: false, back: false, left: true, right: false }
    : { front: true, back: false, left: false, right: false };
}

/**
 * Kinds of part that are notched around others that cross them, rather than
 * stopping short. A divider runs the full height of the sides and is notched
 * around the front and back stretchers, as a shop builds it.
 */
const NOTCHED_AROUND: Partial<Record<CustomPartKind, CustomPartKind[]>> = {
  divider: ['stretcher'],
  side: ['toeKick'],
};

/**
 * Crossings whose notch runs out to the nearer edge even where the other part
 * stops short of it. A side's toe notch is cut from the floor up to the top of
 * the toe kick and from the front edge back to the back of the kick board: the
 * board sits in the back of the notch, and the toe space in front of it is cut
 * away too.
 */
const NOTCH_TO_EDGE: Partial<Record<CustomPartKind, CustomPartKind[]>> = {
  side: ['toeKick'],
};

/** A corner of a designed part cut away for another part that crosses it. */
export interface DesignNotch {
  /** Directions across the part's face that `notch.u` and `notch.v` run along. */
  uAxis: Axis;
  vAxis: Axis;
  notch: CornerNotch;
  /** The part the notch makes room for. */
  forId: string;
  forName: string;
}

const NOTCH_EPS = 1 / 64;

/** The note a side broken out of a cabinet used to carry for its toe notch. */
const LEGACY_TOE_NOTE = 'Cut the toe notch at the front bottom corner';

/**
 * Where a part is notched for the parts that cross it. A notch is cut only
 * where the other part passes right through the panel's thickness at one of
 * its corners, the way a stretcher crosses the top front corner of a
 * divider. Anything else that runs into the panel is left as drawn, and the
 * overlap check still flags it.
 */
export function partNotches(part: CustomPart, parts: CustomPart[]): DesignNotch[] {
  const kinds = NOTCHED_AROUND[part.kind];
  if (!kinds) return [];
  const { thick } = partAxes(part);
  const { u, v } = faceAxes(thick);
  const out: DesignNotch[] = [];
  const span = (o: CustomPart, a: Axis, toEdge: boolean) => {
    const p0 = posAlong(part, a);
    const p1 = p0 + sizeAlong(part, a);
    const lo = Math.max(p0, posAlong(o, a));
    const hi = Math.min(p1, posAlong(o, a) + sizeAlong(o, a));
    if (hi - lo <= NOTCH_EPS) return null;
    const atMin = lo <= p0 + NOTCH_EPS;
    const atMax = hi >= p1 - NOTCH_EPS;
    // Clear across the panel would cut it in two.
    if (atMin && atMax) return null;
    if (!atMin && !atMax) {
      // Inside it is a hole, unless the notch runs out to the nearer edge.
      if (!toEdge) return null;
      return p1 - hi <= lo - p0 ? { end: 'max' as const, size: p1 - lo } : { end: 'min' as const, size: hi - p0 };
    }
    return { end: atMin ? ('min' as const) : ('max' as const), size: hi - lo };
  };
  for (const o of parts) {
    if (o.id === part.id || !kinds.includes(o.kind)) continue;
    const t0 = posAlong(part, thick);
    const t1 = t0 + sizeAlong(part, thick);
    if (posAlong(o, thick) > t0 + NOTCH_EPS || posAlong(o, thick) + sizeAlong(o, thick) < t1 - NOTCH_EPS) continue;
    const toEdge = !!NOTCH_TO_EDGE[part.kind]?.includes(o.kind);
    const reaches = (a: Axis) => span(o, a, false);
    // Only one direction may be carried out to the edge: the other has to meet
    // an end already, or the notch would be a guess.
    let su = reaches(u);
    let sv = reaches(v);
    if (toEdge && !su && sv) su = span(o, u, true);
    else if (toEdge && su && !sv) sv = span(o, v, true);
    if (!su || !sv) continue;
    out.push({
      uAxis: u,
      vAxis: v,
      notch: { uEnd: su.end, vEnd: sv.end, u: su.size, v: sv.size },
      forId: o.id,
      forName: o.name || PART_KINDS[o.kind]?.label || 'part',
    });
  }
  return out;
}

/** How far a notch runs in from its corner along one direction, in shop words. */
const INWARD: Record<Axis, { min: string; max: string }> = {
  x: { min: 'across', max: 'across' },
  y: { min: 'up', max: 'down' },
  z: { min: 'forward', max: 'back' },
};

/** "Notch the top front corner 3/4" down x 4" back for the Front stretcher" */
export function notchNote(n: DesignNotch): string {
  const legs = [
    { a: n.uAxis, end: n.notch.uEnd, size: n.notch.u },
    { a: n.vAxis, end: n.notch.vEnd, size: n.notch.v },
  ].sort((p, q) => (p.a === 'y' ? -1 : q.a === 'y' ? 1 : 0));
  const corner = cornerWords(n.uAxis, n.notch.uEnd, n.vAxis, n.notch.vEnd);
  const sizes = legs.map((l) => `${formatFrac(snap32(l.size), 32)}" ${INWARD[l.a][l.end]}`).join(' x ');
  return `Notch the ${corner} corner ${sizes} for the ${n.forName}`;
}

/** The same notches in the cut list's terms: `u` along the part's length, `v` along its width. */
function cutNotches(notches: DesignNotch[], length: Axis, width: Axis): CornerNotch[] {
  const out: CornerNotch[] = [];
  for (const n of notches) {
    const along = (a: Axis) =>
      a === n.uAxis ? { end: n.notch.uEnd, size: n.notch.u } : a === n.vAxis ? { end: n.notch.vEnd, size: n.notch.v } : null;
    const l = along(length);
    const w = along(width);
    if (!l || !w) continue;
    out.push({ uEnd: l.end, vEnd: w.end, u: snap32(l.size), v: snap32(w.size) });
  }
  return out;
}

export interface CustomPartInput {
  name: string;
  category: PartCategory;
  materialId: string;
  length: number;
  width: number;
  qty: number;
  grain: Part['grain'];
  banded: EdgeFlags;
  notes?: string;
  notches?: CornerNotch[];
}

/** Drawer box size behind a front, filled in where the part leaves it out. */
export function drawerBoxSize(
  part: CustomPart,
  cabinet: Pick<Cabinet, 'depth'>,
  spec: Pick<ConstructionSpec, 'drawerSlideClearance' | 'drawerBoxDepthReduction' | 'drawerBoxHeightReduction'>,
): { width: number; height: number; depth: number } {
  const width = part.boxWidth ?? Math.max(4, part.w - 1 - 2 * spec.drawerSlideClearance);
  const height = part.boxHeight ?? Math.max(2.5, part.h - 1 - spec.drawerBoxHeightReduction);
  // Behind the front, less the usual allowance for the slides and the back.
  const behind = Math.max(0, cabinet.depth - (part.z + part.d));
  const depth = part.boxDepth ?? Math.max(6, Math.floor(cabinet.depth - part.d - Math.max(spec.drawerBoxDepthReduction, behind)));
  return { width: snap32(width), height: snap32(height), depth: snap32(depth) };
}

/** Cut-list parts for a designed cabinet, plus anything worth warning about. */
export function customPartInputs(
  cabinet: Cabinet,
  project: Pick<Project, 'materials'> & Partial<Pick<Project, 'defaultDrawerBottomMaterialId'>>,
  spec: ConstructionSpec,
): { inputs: CustomPartInput[]; warnings: string[] } {
  const parts = cabinet.design?.parts ?? [];
  const inputs: CustomPartInput[] = [];
  const warnings: string[] = [];
  for (const p of parts) {
    const info = PART_KINDS[p.kind] ?? PART_KINDS.side;
    const materialId = partMaterialId(cabinet, p, project);
    const { length, width } = partAxes(p);
    const off = info.category === 'cornerBlock' ? null : thicknessMismatch(cabinet, p, project, spec);
    if (off) {
      const mat = findMaterial(project.materials, materialId);
      const what = cutsAtFrameThickness(info.category, materialId, cabinet, spec)
        ? `face frames are ${formatFrac(off.stock)}" (Settings > Construction)`
        : `${mat?.name ?? 'its material'} is ${formatFrac(off.stock)}"`;
      warnings.push(
        `${cabinet.name}: "${p.name}" is drawn ${formatFrac(off.drawn)}" thick but ${what}. ` +
          `The cut list cuts it at ${formatFrac(off.stock)}".`,
      );
    }
    if (p.kind === 'block' && p.braceGap !== undefined) {
      const b = braceCut(p);
      inputs.push({
        name: p.name || info.label,
        category: info.category,
        materialId,
        length: b.longEdge,
        width: b.rip,
        qty: 1,
        grain: 'length',
        banded: bandFlags(p, length, width),
        notes:
          p.notes ??
          `${formatFrac(snap32(b.rip))}" rip, both ends cut 45° the opposite way, ${formatFrac(snap32(p.braceGap))}" short of the corner to leave a screw hole`,
      });
    } else {
      const notches = partNotches(p, parts);
      // Designs saved before the notch was worked out carry it as a loose note.
      const ownNote = notches.length && p.notes === LEGACY_TOE_NOTE ? undefined : p.notes;
      const notes = [ownNote, ...notches.map(notchNote)].filter(Boolean).join('. ');
      const cut = cutNotches(notches, length, width);
      inputs.push({
        name: p.name || info.label,
        category: info.category,
        materialId,
        length: sizeAlong(p, length),
        width: sizeAlong(p, width),
        qty: 1,
        grain: p.grain === 'none' ? 'none' : 'length',
        banded: bandFlags(p, length, width),
        notes: notes || undefined,
        ...(cut.length ? { notches: cut } : {}),
      });
    }

    if (p.kind === 'drawerFront' && p.drawerBox) {
      const spec2 = spec;
      const box = drawerBoxSize(p, cabinet, spec2);
      const dbt = materialThickness(project.materials, cabinet.drawerBoxMaterialId);
      const groove = spec.drawerBottomGroove ?? 0.25;
      const bottomId = cabinet.drawerBottomMaterialId ?? project.defaultDrawerBottomMaterialId ?? cabinet.drawerBoxMaterialId;
      const label = p.name || 'Drawer';
      const band: EdgeFlags = { front: true, back: false, left: false, right: false };
      inputs.push(
        {
          name: `${label} Box Side`,
          category: 'drawerBoxSide',
          materialId: cabinet.drawerBoxMaterialId,
          length: box.depth,
          width: box.height,
          qty: 2,
          grain: 'length',
          banded: band,
        },
        {
          name: `${label} Box Front/Back`,
          category: 'drawerBoxFrontBack',
          materialId: cabinet.drawerBoxMaterialId,
          length: box.width - 2 * dbt,
          width: box.height,
          qty: 2,
          grain: 'length',
          banded: band,
        },
        {
          name: `${label} Bottom`,
          category: 'drawerBottom',
          materialId: bottomId,
          length: box.width - 2 * dbt + 2 * groove,
          width: box.depth - 2 * dbt + 2 * groove,
          qty: 1,
          grain: 'none',
          banded: { front: false, back: false, left: false, right: false },
          notes: `In a ${formatFrac(groove)}"-deep groove all round`,
        },
      );
    }
  }
  warnings.push(...overlapWarnings(cabinet));
  return { inputs, warnings };
}

/** How far two parts run into each other along one axis. */
function overlapAlong(a: CustomPart, b: CustomPart, axis: Axis): number {
  const a0 = posAlong(a, axis);
  const b0 = posAlong(b, axis);
  return Math.min(a0 + sizeAlong(a, axis), b0 + sizeAlong(b, axis)) - Math.max(a0, b0);
}

/**
 * Pairs of parts that run into each other by more than a dado or rabbet
 * would house, which can't be built as drawn.
 */
export const OVERLAP_ALLOWANCE = 0.4;
export function overlappingParts(parts: CustomPart[]): [CustomPart, CustomPart][] {
  const out: [CustomPart, CustomPart][] = [];
  const tol = OVERLAP_ALLOWANCE;
  // A divider notched around a stretcher meets it in the notch, not inside it.
  const notched = new Set<string>();
  for (const p of parts) for (const n of partNotches(p, parts)) notched.add(`${p.id}|${n.forId}`);
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i];
      const b = parts[j];
      if (notched.has(`${a.id}|${b.id}`) || notched.has(`${b.id}|${a.id}`)) continue;
      if (AXES.every((ax) => overlapAlong(a, b, ax) > tol)) out.push([a, b]);
    }
  }
  return out;
}

function overlapWarnings(cabinet: Cabinet): string[] {
  const pairs = overlappingParts(cabinet.design?.parts ?? []);
  const shown = pairs.slice(0, 4).map(([a, b]) => `${cabinet.name}: "${a.name}" and "${b.name}" overlap.`);
  if (pairs.length > 4) shown.push(`${cabinet.name}: ${pairs.length - 4} more parts overlap.`);
  return shown;
}

/** What the estimate counts in a designed cabinet. */
export interface DesignCounts {
  doors: number;
  drawers: number;
  falseFronts: number;
  shelves: number;
  adjustableShelves: number;
  frameParts: number;
  finishedPanels: number;
}

export function designCounts(design: CustomDesign | undefined): DesignCounts {
  const parts = design?.parts ?? [];
  const n = (f: (p: CustomPart) => boolean) => parts.filter(f).length;
  return {
    doors: n((p) => p.kind === 'door'),
    drawers: n((p) => p.kind === 'drawerFront' && !!p.drawerBox),
    falseFronts: n((p) => p.kind === 'drawerFront' && !p.drawerBox),
    shelves: n((p) => p.kind === 'shelf'),
    adjustableShelves: n((p) => p.kind === 'shelf' && !!p.adjustable),
    frameParts: n((p) => p.kind === 'faceFrameStile' || p.kind === 'faceFrameRail'),
    finishedPanels: n((p) => p.kind === 'finishedPanel'),
  };
}

/**
 * The counts the estimate and the hardware takeoff use for any cabinet. One
 * place, so a designed cabinet's doors and drawers are counted from its parts
 * and a recipe cabinet's from its settings.
 */
export function cabinetCounts(cab: Cabinet): {
  doors: number;
  drawers: number;
  falseFronts: number;
  pinnedShelves: number;
  finishedEnds: number;
} {
  if (cab.design) {
    const c = designCounts(cab.design);
    return {
      doors: c.doors,
      drawers: c.drawers,
      falseFronts: c.falseFronts,
      pinnedShelves: c.adjustableShelves,
      finishedEnds: c.finishedPanels,
    };
  }
  const real = cab.drawers.filter((d) => !d.falseFront).length;
  return {
    doors: cab.doorCount,
    drawers: real,
    falseFronts: cab.drawers.length - real,
    pinnedShelves: cab.adjustableShelves ? cab.shelfCount : 0,
    finishedEnds: (cab.finishedLeft ? 1 : 0) + (cab.finishedRight ? 1 : 0),
  };
}

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

export interface DesignBounds {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
}

export function designBounds(parts: CustomPart[]): DesignBounds | null {
  if (parts.length === 0) return null;
  return {
    x0: Math.min(...parts.map((p) => p.x)),
    y0: Math.min(...parts.map((p) => p.y)),
    z0: Math.min(...parts.map((p) => p.z)),
    x1: Math.max(...parts.map((p) => p.x + p.w)),
    y1: Math.max(...parts.map((p) => p.y + p.h)),
    z1: Math.max(...parts.map((p) => p.z + p.d)),
  };
}

/**
 * Move the parts so the cabinet's left, bottom, back corner sits at zero and
 * give the cabinet the size they take up. Run on every edit, so a part pulled
 * past the old outline makes the cabinet bigger and the run makes room.
 */
export function fitCabinetToDesign(cab: Cabinet): Cabinet {
  const parts = cab.design?.parts ?? [];
  const b = designBounds(parts);
  if (!b) return cab;
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  const moved = parts.map((p) => ({ ...p, x: r(p.x - b.x0), y: r(p.y - b.y0), z: r(p.z - b.z0) }));
  return {
    ...cab,
    width: r(b.x1 - b.x0),
    height: r(b.y1 - b.y0),
    depth: r(b.z1 - b.z0),
    design: { ...cab.design!, parts: moved },
  };
}

export function makePart(kind: CustomPartKind, at: Partial<CustomPart> = {}): CustomPart {
  const info = PART_KINDS[kind];
  return {
    id: newId(),
    name: info.label,
    kind,
    x: 0,
    y: 0,
    z: 0,
    w: 12,
    h: 12,
    d: 0.75,
    slot: info.slot,
    grain: 'y',
    edges: info.edges,
    ...(kind === 'drawerFront' ? { drawerBox: true } : {}),
    ...(kind === 'shelf' ? { adjustable: true } : {}),
    ...(kind === 'door' ? { hinge: 'left' as const } : {}),
    ...at,
  };
}

/** Names already used, so a new part gets "Shelf 2" rather than a second "Shelf". */
function nextName(parts: CustomPart[], base: string): string {
  const used = new Set(parts.map((p) => p.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

/**
 * A new part sized and placed to suit the cabinet it goes in: a shelf spans
 * the inside between the sides at mid height, a door covers the front, and so
 * on. Anything the user doesn't like they move afterwards; the point is that
 * it lands somewhere sensible instead of at the origin.
 */
export function partForCabinet(
  kind: CustomPartKind,
  cabinet: Pick<Cabinet, 'width' | 'height' | 'depth' | 'type' | 'design'>,
  t = 0.75,
): CustomPart {
  const parts = cabinet.design?.parts ?? [];
  const W = Math.max(cabinet.width, 6);
  const H = Math.max(cabinet.height, 6);
  const D = Math.max(cabinet.depth, 6);
  const kick = cabinet.type === 'wall' ? 0 : Math.min(4, H / 4);
  const inW = Math.max(1, W - 2 * t);
  const name = (s: string) => nextName(parts, s);
  switch (kind) {
    case 'side':
      return makePart(kind, { name: name('Side'), x: 0, y: 0, z: 0, w: t, h: H, d: D, grain: 'y' });
    case 'divider':
      return fitDivider(
        makePart(kind, { name: name('Divider'), x: W / 2 - t / 2, y: kick + t, z: t, w: t, h: H - kick - 2 * t, d: D - t, grain: 'y' }),
        parts,
      );
    case 'bottom':
      return makePart(kind, { name: name('Bottom'), x: t, y: kick, z: t, w: inW, h: t, d: D - t, grain: 'x' });
    case 'top':
      return makePart(kind, { name: name('Top'), x: t, y: H - t, z: t, w: inW, h: t, d: D - t, grain: 'x' });
    case 'shelf':
      return makePart(kind, { name: name('Shelf'), x: t, y: snap32((H + kick) / 2), z: t, w: inW, h: t, d: D - t - 1, grain: 'x' });
    case 'back':
      return makePart(kind, { name: name('Back'), x: t, y: kick, z: 0, w: inW, h: H - kick, d: t, grain: 'y', slot: 'back' });
    case 'stretcher':
      return makePart(kind, { name: name('Stretcher'), x: t, y: H - t, z: D - 4, w: inW, h: t, d: 4, grain: 'x' });
    case 'nailer':
      return makePart(kind, { name: name('Nailer'), x: t, y: H - 4, z: t, w: inW, h: 4, d: t, grain: 'x' });
    case 'toeKick':
      return makePart(kind, { name: name('Toe kick'), x: 0, y: 0, z: D - 3 - t, w: W, h: Math.max(kick, 4), d: t, grain: 'x' });
    case 'door':
      return makePart(kind, { name: name('Door'), x: 0, y: kick, z: D, w: W, h: H - kick, d: t, grain: 'y', slot: 'face' });
    case 'drawerFront':
      return makePart(kind, { name: name('Drawer'), x: 0, y: H - 6, z: D, w: W, h: 6, d: t, grain: 'x', slot: 'face' });
    case 'faceFrameStile':
      return makePart(kind, { name: name('Frame stile'), x: 0, y: kick, z: D, w: 1.5, h: H - kick, d: t, grain: 'y', slot: 'face' });
    case 'faceFrameRail':
      return makePart(kind, { name: name('Frame rail'), x: 1.5, y: H - 1.5, z: D, w: Math.max(1, W - 3), h: 1.5, d: t, grain: 'x', slot: 'face' });
    case 'filler':
      return makePart(kind, { name: name('Filler'), x: W, y: kick, z: D - t, w: 3, h: H - kick, d: t, grain: 'y', slot: 'face' });
    case 'finishedPanel':
      return makePart(kind, { name: name('Finished panel'), x: W, y: 0, z: 0, w: t, h: H, d: D + t, grain: 'y', slot: 'face' });
    case 'block': {
      // A squaring brace laid flat across the back left corner, in front of
      // the back stretcher and level with the top.
      const reach = braceReach(DEFAULT_BRACE);
      return makePart(kind, {
        name: name('Squaring block'),
        x: t,
        y: H - t,
        z: t + 0.25,
        w: reach,
        h: t,
        d: reach,
        grain: 'none',
        braceGap: DEFAULT_BRACE.gap,
      });
    }
  }
}

/**
 * Stand a divider the way a shop builds one: on the bottom, as tall as the
 * sides, and from the face of the back to the front edge of the sides. Where
 * it then runs through the stretchers it is notched around them (see
 * `partNotches`), so nothing has to be cut short to clear them. Keeps the
 * divider's place across the cabinet and its thickness. With no sides,
 * bottom or back to go by, that edge stays where it is.
 */
export function fitDivider(divider: CustomPart, parts: CustomPart[]): CustomPart {
  const others = parts.filter((p) => p.id !== divider.id);
  const x0 = divider.x;
  const x1 = divider.x + divider.w;
  const covers = (p: CustomPart) => p.x <= x0 + NOTCH_EPS && p.x + p.w >= x1 - NOTCH_EPS;
  const sides = others.filter((p) => p.kind === 'side');
  const bottoms = others.filter((p) => p.kind === 'bottom' && covers(p));
  const backs = others.filter((p) => p.kind === 'back' && covers(p));
  const top = sides.length ? Math.max(...sides.map((p) => p.y + p.h)) : divider.y + divider.h;
  const front = sides.length ? Math.max(...sides.map((p) => p.z + p.d)) : divider.z + divider.d;
  // The highest bottom under the divider, and the frontmost back behind it.
  const floor = bottoms.length ? Math.max(...bottoms.map((p) => p.y + p.h)) : divider.y;
  const rear = backs.length ? Math.max(...backs.map((p) => p.z + p.d)) : divider.z;
  if (top - floor < MIN_PART_SIZE || front - rear < MIN_PART_SIZE) return divider;
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  return { ...divider, y: r(floor), h: r(top - floor), z: r(rear), d: r(front - rear) };
}

/** A plain box to start from: sides, bottom, top or stretchers, back and kick. */
export function starterDesign(
  type: CabinetType,
  size: { width: number; height: number; depth: number },
  t = 0.75,
  bt = 0.25,
  /** Squaring braces for the back corners of a base, when the job uses them. */
  blocks?: { rip: number; gap: number },
): CustomDesign {
  const { width: W, height: H, depth: D } = size;
  const kick = type === 'wall' ? 0 : 4;
  const inW = W - 2 * t;
  const parts: CustomPart[] = [
    makePart('side', { name: 'Left side', x: 0, y: 0, z: 0, w: t, h: H, d: D }),
    makePart('side', { name: 'Right side', x: W - t, y: 0, z: 0, w: t, h: H, d: D }),
    makePart('bottom', { name: 'Bottom', x: t, y: kick, z: bt, w: inW, h: t, d: D - bt, grain: 'x' }),
    makePart('back', { name: 'Back', x: t, y: kick + t, z: 0, w: inW, h: H - kick - t - (type === 'wall' ? t : 0), d: bt, grain: 'y', slot: 'back' }),
  ];
  if (type === 'wall' || type === 'tall') {
    parts.push(makePart('top', { name: 'Top', x: t, y: H - t, z: bt, w: inW, h: t, d: D - bt, grain: 'x' }));
  } else {
    parts.push(
      makePart('stretcher', { name: 'Front stretcher', x: t, y: H - t, z: D - 4, w: inW, h: t, d: 4, grain: 'x' }),
      makePart('stretcher', { name: 'Back stretcher', x: t, y: H - 4, z: bt, w: inW, h: 4, d: t, grain: 'x' }),
    );
    if (blocks) {
      const reach = Math.min(braceReach(blocks), inW / 2);
      for (const [label, x] of [['Squaring block left', t], ['Squaring block right', W - t - reach]] as const) {
        parts.push(
          makePart('block', { name: label, x, y: H - t, z: bt + t, w: reach, h: t, d: reach, grain: 'none', braceGap: blocks.gap }),
        );
      }
    }
  }
  if (kick > 0) {
    parts.push(makePart('toeKick', { name: 'Toe kick', x: t, y: 0, z: D - 3 - t, w: inW, h: kick, d: t, grain: 'x' }));
  }
  return { parts };
}

export function duplicatePart(parts: CustomPart[], part: CustomPart): CustomPart {
  // Offset along the part's thinnest direction so the copy sits beside it
  // rather than inside it.
  const { thick } = partAxes(part);
  const shift = sizeAlong(part, thick) + 1;
  return {
    ...part,
    id: newId(),
    name: nextName(parts, part.name.replace(/ \d+$/, '')),
    [POS_OF[thick]]: posAlong(part, thick) + shift,
  };
}

/** Mirror a part left to right across the middle of the cabinet. */
export function mirrorPart(parts: CustomPart[], part: CustomPart, cabinetWidth: number): CustomPart {
  const flippedName = /left/i.test(part.name)
    ? part.name.replace(/left/i, (m) => (m[0] === 'L' ? 'Right' : 'right'))
    : /right/i.test(part.name)
      ? part.name.replace(/right/i, (m) => (m[0] === 'R' ? 'Left' : 'left'))
      : nextName(parts, part.name.replace(/ \d+$/, ''));
  return {
    ...part,
    id: newId(),
    name: flippedName,
    x: cabinetWidth - part.x - part.w,
    ...(part.hinge ? { hinge: part.hinge === 'left' ? ('right' as const) : ('left' as const) } : {}),
  };
}

/** Round a value to the nearest step, the designer's snap. */
export function snapTo(v: number, step: number): number {
  if (!step) return v;
  return Math.round(v / step) * step;
}

/** Clean up a design read from storage or another device. */
export function normalizeDesign(raw: unknown): CustomDesign | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const list = Array.isArray((raw as CustomDesign).parts) ? (raw as CustomDesign).parts : [];
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const parts: CustomPart[] = list
    .filter((p): p is CustomPart => !!p && typeof p === 'object')
    .map((p) => {
      const kind: CustomPartKind = p.kind in PART_KINDS ? p.kind : 'side';
      const base = makePart(kind);
      return {
        ...base,
        ...p,
        id: typeof p.id === 'string' && p.id ? p.id : base.id,
        name: typeof p.name === 'string' ? p.name : base.name,
        kind,
        x: num(p.x, 0),
        y: num(p.y, 0),
        z: num(p.z, 0),
        w: Math.max(MIN_PART_SIZE, num(p.w, base.w)),
        h: Math.max(MIN_PART_SIZE, num(p.h, base.h)),
        d: Math.max(MIN_PART_SIZE, num(p.d, base.d)),
        slot: (['box', 'face', 'back', 'drawerBox'] as const).includes(p.slot) ? p.slot : base.slot,
        grain: (['x', 'y', 'z', 'none'] as const).includes(p.grain) ? p.grain : base.grain,
        edges: (['none', 'front', 'all'] as const).includes(p.edges) ? p.edges : base.edges,
      };
    })
    .map((p) => {
      // Only a block can be a brace, and only with a usable gap.
      const ok = p.kind === 'block' && typeof p.braceGap === 'number' && Number.isFinite(p.braceGap) && p.braceGap >= 0;
      if (ok || p.braceGap === undefined) return p;
      const { braceGap: _dropped, ...rest } = p;
      return rest;
    });
  return { parts };
}

/**
 * Stretch a design along one direction to a new overall size.
 *
 * Whatever sits near either end stays its size and keeps its distance from
 * that end (the sides, a stile, a toe kick setback), and everything between
 * is stretched to make up the difference, so shelves, tops and a pair of doors
 * grow with the cabinet. A thin part standing across the stretch, such as a
 * divider, keeps its thickness and moves with its centre.
 */
export function stretchDesign(parts: CustomPart[], axis: Axis, from: number, to: number): CustomPart[] {
  if (from <= 0 || Math.abs(from - to) < 1e-6) return parts;
  const E = Math.min(3, from / 4);
  const mid = (c: number) => {
    if (c <= E + 1e-6) return c;
    if (c >= from - E - 1e-6) return c + (to - from);
    return E + ((c - E) * (to - 2 * E)) / (from - 2 * E);
  };
  const P = POS_OF[axis];
  const S = SIZE_OF[axis];
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  return parts.map((p) => {
    const a = p[P];
    const b = a + p[S];
    const { thick } = partAxes(p);
    if (thick === axis) {
      // Keep the stock thickness; follow whichever end it sits against.
      const size = p[S];
      let start: number;
      if (a <= E + 1e-6) start = a;
      else if (b >= from - E - 1e-6) start = a + (to - from);
      else start = mid(a + size / 2) - size / 2;
      return { ...p, [P]: r(start) };
    }
    const a2 = mid(a);
    const b2 = mid(b);
    return { ...p, [P]: r(a2), [S]: r(Math.max(MIN_PART_SIZE, b2 - a2)) };
  });
}

/**
 * Make a designed cabinet's parts fill the size the cabinet says it is. Any
 * action that resizes a cabinet (the size fields, stretching a run to fill a
 * wall) only sets width, height and depth; this carries that onto the parts.
 */
export function syncDesignToSize(cab: Cabinet): Cabinet {
  const parts = cab.design?.parts;
  if (!parts || parts.length === 0) return cab;
  const b = designBounds(parts)!;
  let next = parts.map((p) => ({ ...p, x: p.x - b.x0, y: p.y - b.y0, z: p.z - b.z0 }));
  const dims: [Axis, number, number][] = [
    ['x', b.x1 - b.x0, cab.width],
    ['y', b.y1 - b.y0, cab.height],
    ['z', b.z1 - b.z0, cab.depth],
  ];
  let changed = false;
  for (const [axis, have, want] of dims) {
    if (Math.abs(have - want) > 1e-4 && want > 0) {
      next = stretchDesign(next, axis, have, want);
      changed = true;
    }
  }
  if (!changed && b.x0 === 0 && b.y0 === 0 && b.z0 === 0) return cab;
  return fitCabinetToDesign({ ...cab, design: { ...cab.design!, parts: next } });
}

/**
 * Move a part by a distance along each direction. The distance moved lands
 * on the snap step, so a part that started on an odd measurement (against a
 * 23/32" side, say) keeps its relation to it.
 */
export function movePart(p: CustomPart, delta: Partial<Record<Axis, number>>, snap = 0): CustomPart {
  const out = { ...p };
  for (const a of AXES) {
    const d = delta[a];
    if (!d) continue;
    out[POS_OF[a]] = posAlong(p, a) + snapTo(d, snap);
  }
  return out;
}

/**
 * Drag one face of a part along a direction: the `max` face grows the part
 * away from its start, the `min` face moves the start and keeps the far side
 * where it was. Never smaller than the smallest part.
 */
export function resizePart(p: CustomPart, axis: Axis, face: 'min' | 'max', delta: number, snap = 0): CustomPart {
  const P = POS_OF[axis];
  const S = SIZE_OF[axis];
  const start = p[P];
  const end = start + p[S];
  const d = snapTo(delta, snap);
  if (face === 'max') {
    const e = Math.max(start + MIN_PART_SIZE, end + d);
    return { ...p, [S]: e - start };
  }
  const s0 = Math.min(end - MIN_PART_SIZE, start + d);
  return { ...p, [P]: s0, [S]: end - s0 };
}

/** Faces of the other parts along one direction, where a dragged part can catch. */
function facesAlong(others: CustomPart[], axis: Axis): number[] {
  const out: number[] = [];
  for (const o of others) out.push(posAlong(o, axis), posAlong(o, axis) + sizeAlong(o, axis));
  return out;
}

/**
 * Catch a moved part against the faces of the others: if either end comes
 * within `tol` of another part's face, it slides the rest of the way. This is
 * what lets a shelf land tight between two sides without typing a number.
 */
export function magnetize(p: CustomPart, others: CustomPart[], axes: Axis[], tol: number): CustomPart {
  let out = { ...p };
  for (const a of axes) {
    const faces = facesAlong(others, a);
    const start = posAlong(out, a);
    const end = start + sizeAlong(out, a);
    let best: number | null = null;
    for (const f of faces) {
      for (const shift of [f - start, f - end]) {
        if (Math.abs(shift) <= tol && (best === null || Math.abs(shift) < Math.abs(best))) best = shift;
      }
    }
    if (best !== null) out = { ...out, [POS_OF[a]]: start + best };
  }
  return out;
}

/** The same catch for one face being dragged, which resizes rather than moves. */
export function magnetizeFace(p: CustomPart, others: CustomPart[], axis: Axis, face: 'min' | 'max', tol: number): CustomPart {
  const faces = facesAlong(others, axis);
  const start = posAlong(p, axis);
  const end = start + sizeAlong(p, axis);
  const at = face === 'min' ? start : end;
  let best: number | null = null;
  for (const f of faces) if (Math.abs(f - at) <= tol && (best === null || Math.abs(f - at) < Math.abs(best - at))) best = f;
  if (best === null) return p;
  if (face === 'max') return best - start >= MIN_PART_SIZE ? { ...p, [SIZE_OF[axis]]: best - start } : p;
  return end - best >= MIN_PART_SIZE ? { ...p, [POS_OF[axis]]: best, [SIZE_OF[axis]]: end - best } : p;
}

/** Set one size of a part, keeping it the right way round. */
export function setPartSize(p: CustomPart, axis: Axis, size: number): CustomPart {
  return { ...p, [SIZE_OF[axis]]: Math.max(MIN_PART_SIZE, size) };
}
