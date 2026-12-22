/**
 * Job operations that are pure functions of a Project: bringing an old saved
 * job up to date, and hanging a cabinet over an appliance. They live here,
 * not in the store, so the app and the Claude connector (src/connector) run
 * the same code.
 */
import type { Appliance, ApplianceKind, Cabinet, Project } from './types';
import { normalizeDesign } from './customDesign';
import {
  COOKTOP_TO_MICROWAVE_CABINET,
  DEFAULT_WALL_TOP,
  makeProject,
  MICROWAVE_OVER_RANGE_CLEARANCE,
  microwaveBottomOverRange,
} from './defaults';
import { migrateAddress } from './address';
import { applyWallPlacements, overlapsInPlan, projectOntoWall, roomCentre, wallFrame } from './geometry';

/** Appliances that mount to the underside of a cabinet rather than the floor. */
export const HANGS_UNDER_CABINET = new Set<ApplianceKind>(['microwave', 'hood']);

/**
 * Bring a project saved by an older build up to the current shape.
 *
 * Projects are real work — a job saved last month must still open after the
 * app gains features. Anything missing is filled from current defaults rather
 * than throwing the file away.
 */
export function migrateProject(input: Project): Project {
  const fresh = makeProject(input.name || 'Project');
  const p: Project = {
    ...input,
    appliances: input.appliances ?? [],
    barTops: input.barTops ?? [],
    // Drop any opening whose wall has since been deleted, or it would be
    // unreachable in the editor and invisible in the drawing.
    windows: (input.windows ?? []).filter((win) =>
      (input.room?.walls ?? []).some((w) => w.id === win.wallId),
    ),
    extras: input.extras ?? [],
    crown: { ...fresh.crown, ...(input.crown ?? {}) },
    lightRail: { ...fresh.lightRail, ...(input.lightRail ?? {}) },
    view: { ...fresh.view, ...(input.view ?? {}) },
    // Spreading fresh first backfills any spec field a saved project predates,
    // so a new setting arrives at its default rather than undefined.
    defaults: { ...fresh.defaults, ...(input.defaults ?? {}) },
    labor: { ...fresh.labor, ...(input.labor ?? {}) },
    pricing: { ...fresh.pricing, ...(input.pricing ?? {}) },
    room: input.room?.walls ? input.room : fresh.room,
    finishes: input.finishes?.length ? input.finishes : fresh.finishes,
    // Drawer bottoms used to be fixed at 1/4" Baltic Birch in the generator,
    // so an older project has no stored choice. Keep what it was building.
    defaultDrawerBottomMaterialId: input.defaultDrawerBottomMaterialId ?? 'bb-14',
    ...migrateAddress(input),
  };

  // A designed cabinet read from a file or another device gets its parts
  // checked, so a damaged entry can't break the drawing or the cut list.
  p.cabinets = (p.cabinets ?? []).map((c) => {
    if (!c.design) return c;
    const design = normalizeDesign(c.design);
    return design ? { ...c, design } : { ...c, design: undefined };
  });

  // Hardware and materials gained entries (corner gear, for instance). Add any
  // the saved file predates without disturbing prices the user has edited.
  const haveHw = new Set(p.hardware?.map((h) => h.id) ?? []);
  p.hardware = [...(p.hardware ?? []), ...fresh.hardware.filter((h) => !haveHw.has(h.id))];
  const haveMat = new Set(p.materials?.map((m) => m.id) ?? []);
  p.materials = [...(p.materials ?? []), ...fresh.materials.filter((m) => !haveMat.has(m.id))];

  /*
   * Squaring block size used to mean the leg of a solid triangle (default 3").
   * It now means the width of the rip the braces are cut from, and the corner
   * hole arrived with that change. A job saved in between carries the old 3"
   * default, which as a rip width is not what anyone chose, so it takes the
   * new default instead. Anything else someone typed is kept.
   */
  if (input.defaults && input.defaults.cornerBlockGap === undefined && input.defaults.cornerBlockSize === 3) {
    p.defaults.cornerBlockSize = fresh.defaults.cornerBlockSize;
  }

  p.cabinets = (p.cabinets ?? []).map((c) => ({
    ...c,
    corner: c.corner ?? 'none',
    // A farmhouse apron and a false front want the same piece of face, so an
    // older project that has both loses the false front.
    drawers: (c.drawers ?? []).filter((d) => !(c.sink?.style === 'farmhouse' && d.falseFront)),
    hingeSide: c.hingeSide ?? 'right',
    joinery:
      c.joinery && c.joinery.cornerBlockGap === undefined && c.joinery.cornerBlockSize === 3
        ? { ...c.joinery, cornerBlockSize: fresh.defaults.cornerBlockSize }
        : c.joinery,
  }));

  /*
   * Sinks used to be appliances standing on the floor, which fought the run
   * packing and the gap maths. Move any into the cabinet they sit over so
   * they behave like the fixture they are.
   */
  const sinkAppliances = (p.appliances ?? []).filter((a) => a.kind === 'sink');
  if (sinkAppliances.length) {
    for (const s of sinkAppliances) {
      const host = p.cabinets.find(
        (c) => c.type !== 'wall' && !c.excluded && overlapsInPlan(c, s),
      );
      if (!host || host.sink) continue;
      const farmhouse = /farm|apron/i.test(s.name);
      host.sink = {
        style: farmhouse ? 'farmhouse' : 'undermount',
        width: Math.min(s.width, host.width - 2),
        frontToBack: Math.max(12, s.depth),
        bowlDepth: Math.max(6, s.height),
        apronHeight: 10,
        faucet: true,
      };
    }
    p.appliances = p.appliances.filter((a) => a.kind !== 'sink');
  }

  /*
   * Appliances used to sit at fixed coordinates, which meant a cabinet
   * resized before one would leapfrog it instead of pushing it along. Attach
   * any that stand against a wall to that wall's run.
   */
  if (p.room?.walls?.length && p.appliances?.length) {
    const centre = roomCentre(p.room);
    for (const a of p.appliances) {
      if (a.wallId) continue;
      let best: { wallId: string; along: number; dist: number } | null = null;
      for (const w of p.room.walls) {
        const frame = wallFrame(w, centre);
        const { along, offset } = projectOntoWall(frame, a.x, a.z);
        if (along < -a.width || along > frame.length) continue;
        if (!best || Math.abs(offset) < best.dist) {
          best = { wallId: w.id, along, dist: Math.abs(offset) };
        }
      }
      if (best && best.dist < Math.max(a.depth, 18)) {
        a.wallId = best.wallId;
        a.along = Math.max(0, best.along);
      }
    }
  }

  // Projects saved before runs were wall-aware laid everything along one axis.
  // Attach those to the first wall at their existing offset so the layout is
  // unchanged on screen but now behaves like a proper run.
  const firstWall = p.room.walls[0];
  if (firstWall) {
    for (const c of p.cabinets) {
      if (c.wallId === undefined && c.rotation === 0 && Math.abs(c.z) < 0.01) {
        c.wallId = firstWall.id;
        c.along = c.x;
      }
    }
  }
  /*
   * Over-range microwaves used to be hung with their top 30" over the range,
   * which left about 13" over the burners. They now hang at the job's
   * clearance to their bottom (20" unless changed). A job saved before that
   * setting existed has every microwave the app placed sitting on the old
   * line, so those move up to the new default, and the cabinet riding on each
   * keeps its top and gets shorter to suit. A microwave anywhere else was put
   * there by hand and stays.
   */
  if (input.defaults && input.defaults.microwaveClearance === undefined) {
    rehangOldMicrowaves(p);
  }

  applyWallPlacements(p);

  return p;
}

/** The space this job leaves between a range and the bottom of a microwave over it. */
export function microwaveClearanceOf(p: Pick<Project, 'defaults'>): number {
  const n = p.defaults?.microwaveClearance;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : MICROWAVE_OVER_RANGE_CLEARANCE;
}

/** Cabinets can't be cut shorter than this when they give way over a unit. */
const SHORTEST_CABINET = 6;

function rehangOldMicrowaves(p: Project) {
  for (const a of p.appliances ?? []) {
    if (a.kind !== 'microwave') continue;
    const cook = cookingUnder(p, a);
    if (!cook) continue;
    const cookTop = cook.mountHeight + cook.height;
    const oldTop = a.mountHeight + a.height;
    if (Math.abs(oldTop - (cookTop + COOKTOP_TO_MICROWAVE_CABINET)) > 1 / 32) continue;
    const rise = microwaveBottomOverRange(cookTop, microwaveClearanceOf(p)) - a.mountHeight;
    if (rise <= 0) continue;
    const riding = p.cabinets.filter(
      (c) => c.overAppliance === a.id && Math.abs((c.mountHeight ?? 54) - oldTop) < 1 / 32,
    );
    // Not if the cabinet over it would end up too short to build.
    if (riding.some((c) => c.height - rise < SHORTEST_CABINET)) continue;
    a.mountHeight += rise;
    for (const c of riding) {
      c.mountHeight = oldTop + rise;
      c.height = Math.round((c.height - rise) * 16) / 16;
    }
  }
}

/**
 * Where the tops of the uppers beside an appliance line up: the cabinets
 * either side of it on its wall first, then the rest of that wall's run, then
 * any wall run, and the standard 84" line when there are no uppers at all.
 */
export function runTopBeside(p: Project, app: Appliance, skipId?: string): number {
  const top = (c: Cabinet) => (c.mountHeight ?? 54) + c.height;
  const uppers = p.cabinets.filter(
    (c) => c.type === 'wall' && !c.excluded && c.id !== skipId && c.overAppliance !== app.id,
  );
  if (app.wallId !== undefined && app.along !== undefined) {
    const from = app.along;
    const to = app.along + app.width;
    const sameWall = uppers.filter((c) => c.wallId === app.wallId && c.along !== undefined);
    const beside = sameWall.filter(
      (c) => Math.abs((c.along ?? 0) + c.width - from) < 1.5 || Math.abs((c.along ?? 0) - to) < 1.5,
    );
    if (beside.length) return Math.max(...beside.map(top));
    if (sameWall.length) return Math.max(...sameWall.map(top));
  }
  if (uppers.length) return Math.max(...uppers.map(top));
  return DEFAULT_WALL_TOP;
}

/**
 * True when a blob looks like a project worth migrating. Only the cabinet
 * list is required — settings, prices and catalogues are all backfilled, so
 * demanding them here would silently discard a perfectly good file.
 */
export function looksLikeProject(v: unknown): v is Project {
  return !!v && typeof v === 'object' && Array.isArray((v as Project).cabinets);
}

/**
 * The range or cooktop an appliance hangs over, if any. Highest first, so a
 * cooktop set in a counter wins over anything below it.
 */
export function cookingUnder(p: Project, app: Appliance): Appliance | undefined {
  return (p.appliances ?? [])
    .filter((a) => a.id !== app.id && (a.kind === 'range' || a.kind === 'cooktop') && overlapsInPlan(a, app))
    .sort((a, b) => b.mountHeight + b.height - (a.mountHeight + a.height))[0];
}

/**
 * Put `cab` directly on top of an appliance: same wall and spot, bottom on the
 * appliance's top, filling up to the line the wall run tops out on.
 *
 * An over-range microwave is hung at the job's clearance over the range
 * first (20" from the burners to its bottom unless changed), and the cabinet
 * fills from its top up to the uppers beside it. Both can still be moved by
 * hand afterwards and move together.
 */
export function stackOver(p: Project, app: Appliance, cab: Cabinet): Cabinet {
  if (app.kind === 'microwave') {
    const cook = cookingUnder(p, app);
    // Only a unit hanging over the burners; a microwave drawer is left alone.
    if (cook && app.mountHeight > cook.mountHeight + cook.height) {
      app.mountHeight = microwaveBottomOverRange(cook.mountHeight + cook.height, microwaveClearanceOf(p));
    }
  }

  const bottom = app.mountHeight + app.height;
  // Fill from the top of the appliance up to the line the uppers beside it
  // top out on, so the fronts stay flush across the run. Never run past the
  // ceiling, whatever the run says.
  const runTop = runTopBeside(p, app, cab.id);
  const ceiling = p.room.ceilingHeight || 96;
  const height = Math.max(SHORTEST_CABINET, Math.round((Math.min(runTop, ceiling) - bottom) * 16) / 16);

  Object.assign(cab, {
    name: `Cabinet over ${app.name.split(' ')[0]}`,
    width: app.width,
    height,
    // Microwave makers cap the cabinet over the unit at 12-13" deep (deeper
    // blocks the top vent), so stay at a standard 12" there.
    depth: app.kind === 'microwave' ? 12 : Math.max(12, Math.min(app.depth, 15)),
    // Inherit the appliance's wall and position along it. Setting only
    // x/z left it unassigned, and re-flow then packed it at the origin
    // of the free-standing run — which looked like it had jumped walls.
    wallId: app.wallId,
    along: app.along,
    x: app.x,
    z: app.z,
    rotation: app.rotation,
    mountHeight: bottom,
    // Rides on the appliance, so it follows wherever that ends up.
    overAppliance: app.id,
    notes: `Sits on the ${app.name}. Verify the appliance's required clearance above.`,
  });
  p.cabinets.push(cab);
  applyWallPlacements(p);
  return cab;
}
