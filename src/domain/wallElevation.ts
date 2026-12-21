import type { Project } from './types';
import {
  footprint,
  projectOntoWall,
  roomCentre,
  runStatus,
  verticalExtent,
  wallFrame,
} from './geometry';

/** One thing drawn on a wall, in the wall's own frame: inches along and up. */
export interface ElevationItem {
  id: string;
  kind: 'cabinet' | 'appliance' | 'window';
  name: string;
  /** Distance along the wall, as seen from the room, left edge first. */
  from: number;
  to: number;
  /** Height above the floor. */
  y0: number;
  y1: number;
  /** Assigned to another wall and only reaching onto this one (a corner unit). */
  foreign: boolean;
  /** Face material id, for the drawing's colour. Cabinets only. */
  faceMaterialId?: string;
  cabinetType?: string;
}

/** Leftover wall at the end of a run, drawn so the gap is visible. */
export interface ElevationGap {
  upper: boolean;
  from: number;
  to: number;
  y0: number;
  y1: number;
}

export interface WallElevation {
  wallId: string;
  length: number;
  /** Height the drawing needs to show: the wall, or whatever reaches above it. */
  height: number;
  items: ElevationItem[];
  gaps: ElevationGap[];
  /** A run is longer than the room it has. */
  over: { upper: boolean; by: number }[];
}

/**
 * Everything on one wall, flattened into the wall's own frame: the drawing a
 * cabinetmaker makes of a wall seen from the middle of the room.
 *
 * Cabinets and appliances assigned to the wall sit at their `along`. Anything
 * from the next wall that reaches onto this one, such as a corner base or a
 * fridge standing in the corner, is projected on so the drawing matches what
 * the run read-out counts against this wall.
 */
export function wallElevation(project: Project, wallId: string): WallElevation | null {
  const wall = project.room.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  const frame = wallFrame(wall, roomCentre(project.room));
  const length = frame.length;
  const items: ElevationItem[] = [];

  const span = (item: Parameters<typeof footprint>[0]) => {
    const f = footprint(item);
    const pts = [
      projectOntoWall(frame, f.x0, f.z0),
      projectOntoWall(frame, f.x1, f.z0),
      projectOntoWall(frame, f.x1, f.z1),
      projectOntoWall(frame, f.x0, f.z1),
    ];
    const from = Math.max(0, Math.min(...pts.map((p) => p.along)));
    const to = Math.min(length, Math.max(...pts.map((p) => p.along)));
    const offset = Math.min(...pts.map((p) => p.offset));
    if (offset > 3 || to - from <= 0.5) return null;
    return { from, to };
  };

  for (const c of project.cabinets) {
    if (c.excluded) continue;
    const mine = c.wallId === wallId;
    const s = mine ? { from: c.along ?? 0, to: (c.along ?? 0) + c.width } : span(c);
    if (!s) continue;
    const [y0, y1] = verticalExtent(c);
    items.push({
      id: c.id,
      kind: 'cabinet',
      name: c.name,
      ...s,
      y0,
      y1,
      foreign: !mine,
      faceMaterialId: c.faceMaterialId,
      cabinetType: c.type,
    });
  }

  for (const a of project.appliances ?? []) {
    const mine = a.wallId === wallId;
    const s = mine ? { from: a.along ?? 0, to: (a.along ?? 0) + a.width } : span(a);
    if (!s) continue;
    const [y0, y1] = verticalExtent(a);
    items.push({ id: a.id, kind: 'appliance', name: a.name, ...s, y0, y1, foreign: !mine });
  }

  for (const w of project.windows ?? []) {
    if (w.wallId !== wallId || w.hidden) continue;
    items.push({
      id: w.id,
      kind: 'window',
      name: w.name,
      from: w.along,
      to: w.along + w.width,
      y0: w.sillHeight,
      y1: w.sillHeight + w.height,
      foreign: false,
    });
  }

  const gaps: ElevationGap[] = [];
  const over: { upper: boolean; by: number }[] = [];
  for (const upper of [false, true]) {
    const status = runStatus(project, wallId, upper);
    if (status.cabinetCount === 0) continue;
    const runItems = items.filter(
      (i) => i.kind === 'cabinet' && !i.foreign && (i.cabinetType === 'wall') === upper,
    );
    // The gap is drawn at the height its run's own cabinets stand.
    const y0 = upper ? Math.min(...runItems.map((i) => i.y0)) : 0;
    const y1 = upper
      ? Math.max(...runItems.map((i) => i.y1))
      : Math.max(...runItems.map((i) => Math.min(i.y1, 36)));
    if (status.remaining > 1 / 16) {
      gaps.push({ upper, from: status.filledTo, to: status.endsAt, y0, y1 });
    }
    const filled = status.used + status.applianceUsed;
    if (filled > status.usable + 1 / 16) over.push({ upper, by: filled - status.usable });
  }

  const top = Math.max(0, ...items.map((i) => i.y1));
  const height = Math.max(Math.min(wall.height, project.room.ceilingHeight || wall.height), top);

  return { wallId, length, height, items, gaps, over };
}
