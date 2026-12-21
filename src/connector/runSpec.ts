/**
 * A run spec is how the Claude connector describes a job: one wall, the base
 * run and the upper run left to right, and a few construction choices. It is
 * small enough for Claude to write and read back, and it turns into a full
 * Project with the same presets and placement rules the app uses when you add
 * cabinets by hand.
 */
import type { Appliance, Cabinet, Construction, DoorMount, Project } from '../domain/types';
import {
  APPLIANCE_PRESETS,
  CABINET_PRESETS,
  makeAppliance,
  makeCabinet,
  makeProject,
  makeRoom,
  wallMountHeight,
} from '../domain/defaults';
import { applyWallPlacements, findCollisions, layoutWarnings } from '../domain/geometry';
import { HANGS_UNDER_CABINET, looksLikeProject, migrateProject, stackOver } from '../domain/jobOps';
import { runProblems } from '../domain/runEdits';
import { findMaterial } from '../domain/materials';
import { formatFrac, parseDim } from '../domain/units';

export type Dim = number | string;

export interface RunItem {
  /** A cabinet preset key, an appliance preset key, or "gap" for open wall. */
  item: string;
  width?: Dim;
  height?: Dim;
  depth?: Dim;
  name?: string;
}

export interface RunSpec {
  name?: string;
  client?: string;
  wall_length: Dim;
  ceiling_height?: Dim;
  construction?: Construction;
  door_mount?: DoorMount;
  box_material?: string;
  face_material?: string;
  base?: RunItem[];
  uppers?: RunItem[];
  /** What to do with wall left over at the end of each run. */
  fill?: 'filler' | 'cabinets' | 'none';
  crown?: boolean;
}

/** Bounds that keep one request a sensible size for a shop job. */
export const LIMITS = {
  maxWall: 50 * 12,
  maxItemsPerRun: 40,
  maxCabinets: 120,
  maxFillerWidth: 6,
};

export class SpecError extends Error {}

export function dim(value: Dim | undefined, label: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? value : parseDim(String(value));
  if (n === null || !Number.isFinite(n)) {
    throw new SpecError(`${label}: "${value}" is not a size. Use inches (36, 34 1/2) or feet (10').`);
  }
  if (n < min || n > max) throw new SpecError(`${label}: ${formatFrac(n)}" is outside ${min}" to ${max}".`);
  return n;
}

const snap16 = (n: number) => Math.round(n * 16) / 16;

export interface LaidOutItem {
  name: string;
  item: string;
  kind: 'cabinet' | 'appliance' | 'gap' | 'filler';
  /** Inches from the left end of the wall to the item's left edge. */
  from: number;
  width: number;
  height?: number;
  depth?: number;
  /** Floor to the item's bottom. */
  mount?: number;
}

export interface RunLayout {
  wallLength: number;
  base: LaidOutItem[];
  uppers: LaidOutItem[];
  baseOpen: number;
  upperOpen: number;
  problems: string[];
}

export interface BuiltRun {
  project: Project;
  layout: RunLayout;
}

/** A fresh job, laid out from a run spec. */
export function buildRunProject(spec: RunSpec): BuiltRun {
  if (!spec || typeof spec !== 'object') throw new SpecError('run: expected an object.');
  const wallLength = dim(spec.wall_length, 'wall_length', 12, LIMITS.maxWall);
  if (wallLength === undefined) throw new SpecError('wall_length is required, for example "10\'" or 120.');
  const ceiling = dim(spec.ceiling_height, 'ceiling_height', 84, 144) ?? 96;

  const p = makeProject(spec.name?.trim() || 'Claude layout');
  p.client = spec.client?.trim() ?? '';
  p.room = makeRoom('singleWall', wallLength, 144, ceiling);
  if (spec.construction) {
    if (spec.construction !== 'frameless' && spec.construction !== 'faceFrame') {
      throw new SpecError('construction must be "frameless" or "faceFrame".');
    }
    p.defaults.construction = spec.construction;
  }
  if (spec.door_mount) {
    if (!['fullOverlay', 'halfOverlay', 'inset'].includes(spec.door_mount)) {
      throw new SpecError('door_mount must be "fullOverlay", "halfOverlay" or "inset".');
    }
    p.defaults.doorMount = spec.door_mount;
  }
  if (spec.box_material) {
    const m = findMaterial(p.materials, spec.box_material);
    if (m?.kind !== 'sheet') throw new SpecError(`box_material "${spec.box_material}" is not a sheet material id.`);
    p.defaultBoxMaterialId = m.id;
  }
  if (spec.face_material) {
    const m = findMaterial(p.materials, spec.face_material);
    if (!m || m.kind === 'edgeband') throw new SpecError(`face_material "${spec.face_material}" is not a sheet or lumber id.`);
    p.defaultFaceMaterialId = m.id;
  }
  if (spec.crown !== undefined) p.crown.enabled = !!spec.crown;

  const wallId = p.room.walls[0].id;
  const fill = spec.fill ?? 'filler';
  const base = laneItems(spec.base, 'base');
  const uppers = laneItems(spec.uppers, 'uppers');

  const baseLaid = placeLane(p, wallId, base, false, wallLength, fill);
  // Tall units in the base run (a pantry, an 84" fridge) block the wall
  // above them too, so the upper run steps past them.
  const blocked = baseLaid.items
    .filter((it) => it.kind !== 'gap' && (it.mount ?? 0) + (it.height ?? 0) > 80)
    .map((it) => ({ from: it.from, to: it.from + it.width }));
  const upperLaid = placeLane(p, wallId, uppers, true, wallLength, fill, blocked);

  if (p.cabinets.length > LIMITS.maxCabinets) throw new SpecError(`More than ${LIMITS.maxCabinets} cabinets.`);
  applyWallPlacements(p);

  const problems = [
    ...runProblems(p, wallId, false),
    ...runProblems(p, wallId, true),
    ...layoutWarnings(p),
    ...findCollisions(p.cabinets, p.appliances)
      .filter((c) => !isStacked(p, c.a, c.b))
      .map((c) => `${c.aName} and ${c.bName} overlap.`),
  ];

  return {
    project: p,
    layout: {
      wallLength,
      base: baseLaid.items,
      uppers: upperLaid.items,
      baseOpen: baseLaid.open,
      upperOpen: upperLaid.open,
      problems: [...new Set(problems)],
    },
  };
}

function laneItems(list: RunItem[] | undefined, label: string): RunItem[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new SpecError(`${label}: expected a list of items.`);
  if (list.length > LIMITS.maxItemsPerRun) throw new SpecError(`${label}: at most ${LIMITS.maxItemsPerRun} items.`);
  return list.map((it, i) => {
    if (typeof it === 'string') return { item: it };
    if (!it || typeof it.item !== 'string') throw new SpecError(`${label}[${i}]: each item needs an "item" key.`);
    return it;
  });
}

function isStacked(p: Project, a: string, b: string): boolean {
  const ca = p.cabinets.find((c) => c.id === a);
  const cb = p.cabinets.find((c) => c.id === b);
  return ca?.overAppliance === b || cb?.overAppliance === a;
}

function placeLane(
  p: Project,
  wallId: string,
  items: RunItem[],
  upper: boolean,
  wallLength: number,
  fill: 'filler' | 'cabinets' | 'none',
  blocked: { from: number; to: number }[] = [],
): { items: LaidOutItem[]; open: number } {
  const laid: LaidOutItem[] = [];
  const counts: Record<string, number> = {};
  let at = 0;

  /** Step past any tall unit the next `width` of run would run into. */
  const advance = (width: number) => {
    let moved = true;
    while (moved) {
      moved = false;
      for (const b of blocked) {
        if (b.from < at + width - 1 / 32 && b.to > at + 1 / 32) {
          at = b.to;
          moved = true;
        }
      }
    }
  };
  /** Where this lane has to stop: the wall end or the next tall unit. */
  const laneEnd = () =>
    Math.min(wallLength, ...blocked.filter((b) => b.from >= at - 1 / 32).map((b) => b.from));

  const pushCabinet = (cab: Cabinet, item: string) => {
    advance(cab.width);
    cab.wallId = wallId;
    cab.along = at;
    p.cabinets.push(cab);
    laid.push({
      name: cab.name,
      item,
      kind: cab.type === 'filler' ? 'filler' : 'cabinet',
      from: at,
      width: cab.width,
      height: cab.height,
      depth: cab.depth,
      mount: cab.mountHeight ?? 0,
    });
    at += cab.width;
  };

  items.forEach((it, i) => {
    const where = `${upper ? 'uppers' : 'base'}[${i}]`;
    const key = it.item.trim();
    const width = dim(it.width, `${where}.width`, 1, 96);
    const height = dim(it.height, `${where}.height`, 4, 108);
    const depth = dim(it.depth, `${where}.depth`, 4, 36);

    if (key === 'gap') {
      if (width === undefined) throw new SpecError(`${where}: a gap needs a width.`);
      laid.push({ name: it.name ?? 'Open wall', item: 'gap', kind: 'gap', from: at, width });
      at += width;
      return;
    }

    const preset = CABINET_PRESETS.find((c) => c.key === key);
    if (preset) {
      const cabUpper = preset.type === 'wall';
      if (preset.type === 'filler') {
        // The filler preset is a base or wall strip; pick the one this lane wants.
        const fp = CABINET_PRESETS.find((c) => c.key === (upper ? 'filler-wall' : 'filler-base'))!;
        const cab = fp.build(makeCabinet('filler', p), p.defaults);
        if (width !== undefined) cab.width = snap16(width);
        cab.name = it.name ?? `Filler ${formatFrac(cab.width)}"`;
        pushCabinet(cab, fp.key);
        return;
      }
      if (cabUpper !== upper) {
        throw new SpecError(
          `${where}: "${key}" is a ${preset.type} cabinet; put it in ${cabUpper ? 'uppers' : 'base'}` +
            (preset.type === 'tall' ? ' (a tall cabinet stands in the base run and takes its wall from the uppers too).' : '.'),
        );
      }
      const seed = makeCabinet(preset.type, p, {
        ...(height !== undefined ? { height } : {}),
        ...(depth !== undefined ? { depth } : {}),
      });
      const cab = preset.build(seed, p.defaults);
      const presetSetHeight = cab.mountHeight !== seed.mountHeight;
      if (width !== undefined) cab.width = snap16(width);
      if (height !== undefined) cab.height = height;
      if (depth !== undefined) cab.depth = depth;
      if (cab.sink) cab.sink = { ...cab.sink, width: Math.min(cab.sink.width, cab.width - 3) };
      const label = preset.label.split('—')[0].trim();
      counts[label] = (counts[label] ?? 0) + 1;
      cab.name = it.name ?? `${label} ${counts[label]}`;
      if (cab.type === 'wall' && !presetSetHeight) cab.mountHeight = wallMountHeight(cab.height, p.cabinets);
      pushCabinet(cab, preset.key);
      return;
    }

    const ap = APPLIANCE_PRESETS.find((a) => a.key === key);
    if (ap) {
      const app: Appliance = makeAppliance(ap);
      const appUpper = app.mountHeight >= 48;
      if (appUpper !== upper) {
        throw new SpecError(`${where}: "${key}" hangs ${appUpper ? 'high; put it in uppers' : 'low; put it in base'}.`);
      }
      if (width !== undefined) app.width = snap16(width);
      if (height !== undefined) app.height = height;
      if (depth !== undefined) app.depth = depth;
      if (it.name) app.name = it.name;
      advance(app.width);
      app.wallId = wallId;
      app.along = at;
      p.appliances.push(app);
      applyWallPlacements(p);
      laid.push({
        name: app.name,
        item: ap.key,
        kind: 'appliance',
        from: at,
        width: app.width,
        height: app.height,
        depth: app.depth,
        mount: app.mountHeight,
      });
      // A microwave or hood up in the wall run gets a cabinet over it, sized
      // to bring its top level with the rest of the uppers, as the app does.
      if (upper && HANGS_UNDER_CABINET.has(app.kind)) {
        const over = stackOver(p, app, makeCabinet('wall', p, { doorCount: 2, shelfCount: 0, drawers: [] }));
        const entry = laid[laid.length - 1];
        entry.mount = app.mountHeight;
        laid.push({
          name: over.name,
          item: 'wall-2door',
          kind: 'cabinet',
          from: at,
          width: over.width,
          height: over.height,
          depth: over.depth,
          mount: over.mountHeight,
        });
      }
      at += app.width;
      return;
    }

    throw new SpecError(
      `${where}: unknown item "${key}". Call cabinetry_catalog for cabinet and appliance keys, or use "gap".`,
    );
  });

  let open = snap16(laneEnd() - at);
  if (items.length && open > 1 / 32 && fill !== 'none') {
    if (fill === 'cabinets' && open >= 9) {
      const count = Math.ceil(open / 36);
      const each = Math.max(9, Math.floor(open / count / 3) * 3);
      const preset = CABINET_PRESETS.find((c) => c.key === (upper ? 'wall-2door' : 'base-door-drawer'))!;
      const end = laneEnd();
      for (let n = 0; n < count && end - at >= each; n++) {
        const seed = makeCabinet(preset.type, p);
        const cab = preset.build(seed, p.defaults);
        cab.width = each;
        if (each < 21) cab.doorCount = 1;
        const label = preset.label.split('—')[0].trim();
        counts[label] = (counts[label] ?? 0) + 1;
        cab.name = `${label} ${counts[label]}`;
        if (cab.type === 'wall') cab.mountHeight = wallMountHeight(cab.height, p.cabinets);
        pushCabinet(cab, preset.key);
      }
      open = snap16(laneEnd() - at);
    }
    if (open > 1 / 32 && open <= LIMITS.maxFillerWidth) {
      const fp = CABINET_PRESETS.find((c) => c.key === (upper ? 'filler-wall' : 'filler-base'))!;
      const cab = fp.build(makeCabinet('filler', p), p.defaults);
      cab.width = open;
      cab.name = `Filler ${formatFrac(open)}"`;
      pushCabinet(cab, fp.key);
      open = 0;
    }
  }
  return { items: laid, open: Math.max(0, open) };
}

/** A job the user exported from the app, brought up to date. */
export function projectFromJob(job: unknown): Project {
  const parsed = typeof job === 'string' ? safeParse(job) : job;
  if (!looksLikeProject(parsed)) {
    throw new SpecError('job: not a Cabinetry job file. It needs at least a "cabinets" list.');
  }
  // Work on a copy: migrateProject fills gaps on the object it is given.
  const p = migrateProject(JSON.parse(JSON.stringify(parsed)) as Project);
  if (p.cabinets.length > LIMITS.maxCabinets) throw new SpecError(`More than ${LIMITS.maxCabinets} cabinets.`);
  return p;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    throw new SpecError('job: the text is not valid JSON.');
  }
}

/** Either input shape the compute tools accept, as a Project. */
export function resolveProject(args: { run?: RunSpec; job?: unknown }): { project: Project; layout?: RunLayout } {
  if (args.run && args.job) throw new SpecError('Give either "run" or "job", not both.');
  if (args.run) return buildRunProject(args.run);
  if (args.job !== undefined) return { project: projectFromJob(args.job) };
  throw new SpecError('Give a "run" (a wall layout) or a "job" (an exported .cabinetry.json).');
}
