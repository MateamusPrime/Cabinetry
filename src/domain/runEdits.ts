/**
 * Editing a run in place: what sits either side of a cabinet, how big the
 * empty stretches of wall are, and whether a change has pushed the run past
 * something it cannot move.
 *
 * Everything works in the wall's own "along" coordinate, the same one
 * `runStatus` uses, so the numbers here agree with the run panel.
 */
import type { Appliance, Cabinet, Project } from './types';
import { roomCentre, runStatus, spanAlongWall, wallFrame } from './geometry';
import { formatFrac as fmt } from './units';

type RunProject = Pick<Project, 'room' | 'cabinets'> & Partial<Pick<Project, 'appliances'>>;

/** Gaps smaller than this are rounding, not wall you could fill. */
const TINY = 1 / 32;

export interface RunSpan {
  /** Id of the cabinet or appliance taking up this stretch of wall. */
  id: string;
  name: string;
  kind: 'cabinet' | 'appliance';
  from: number;
  to: number;
}

/** True when a cabinet hangs in the wall run rather than standing in the base run. */
export function isUpperCabinet(c: Pick<Cabinet, 'type'>): boolean {
  return c.type === 'wall';
}

/**
 * Everything taking up wall in one run, in order along the wall.
 *
 * The run's own cabinets count, and so does anything else standing against
 * this wall at that height: a range or fridge in a base run, a microwave
 * hung under a bridge or a tall pantry in a wall run.
 */
export function runOccupancy(project: RunProject, wallId: string, upper: boolean): RunSpan[] {
  const wall = project.room.walls.find((w) => w.id === wallId);
  if (!wall) return [];
  const frame = wallFrame(wall, roomCentre(project.room));
  const length = frame.length;
  const spans: RunSpan[] = [];

  for (const c of project.cabinets) {
    if (c.excluded) continue;
    if (c.wallId === wallId && isUpperCabinet(c) === upper) {
      const from = c.along ?? 0;
      spans.push({ id: c.id, name: c.name, kind: 'cabinet', from, to: from + c.width });
      continue;
    }
    const s = spanAlongWall(c, frame, length, upper);
    if (s) spans.push({ id: c.id, name: c.name, kind: 'cabinet', ...s });
  }
  for (const a of project.appliances ?? []) {
    const s = spanAlongWall(a as Appliance, frame, length, upper);
    if (s) spans.push({ id: a.id, name: a.name, kind: 'appliance', ...s });
  }

  return spans.sort((a, b) => a.from - b.from || a.to - b.to);
}

export interface RunGap {
  from: number;
  to: number;
  width: number;
  /** What is on the left of the gap, if anything — the wall's corner otherwise. */
  before?: string;
  /** What is on the right of the gap. */
  after?: string;
}

/**
 * Empty stretches of wall *inside* a run: between one unit and the next.
 *
 * The leftover at the far end of the run is already shown as the run's gap,
 * so it is left out here. A gap before the first unit is included, because
 * that is wall nobody will see on the run panel.
 */
export function runGaps(project: RunProject, wallId: string, upper: boolean): RunGap[] {
  const spans = runOccupancy(project, wallId, upper);
  if (spans.length === 0) return [];
  const status = runStatus(project, wallId, upper);
  const out: RunGap[] = [];

  let cursor = status.startsAt;
  let leftName: string | undefined;
  for (const s of spans) {
    if (s.to <= cursor + TINY) continue;
    if (s.from > cursor + TINY && s.from < status.endsAt) {
      const to = Math.min(s.from, status.endsAt);
      out.push({ from: cursor, to, width: to - cursor, before: leftName, after: s.name });
    }
    if (s.to > cursor) {
      cursor = s.to;
      leftName = s.name;
    }
  }
  return out.filter((g) => g.width > TINY);
}

export interface Neighbour {
  /** Empty wall between the cabinet and this neighbour. Zero when they touch. */
  gap: number;
  /** Name of the cabinet or appliance, or null for the end of the wall. */
  name: string | null;
  kind: 'cabinet' | 'appliance' | 'wall';
}

/**
 * What sits immediately either side of a cabinet in its run, and how much
 * empty wall lies between. This is what "stretch to next" fills.
 *
 * Anything that overlaps the cabinet itself — the microwave hanging under a
 * bridge — is not a neighbour, it is part of the same bay.
 */
export function cabinetNeighbours(
  project: RunProject,
  cabinetId: string,
): { previous: Neighbour; next: Neighbour } | null {
  const cab = project.cabinets.find((c) => c.id === cabinetId);
  if (!cab || !cab.wallId || cab.excluded) return null;
  const upper = isUpperCabinet(cab);
  const status = runStatus(project, cab.wallId, upper);
  const left = cab.along ?? 0;
  const right = left + cab.width;

  const others = runOccupancy(project, cab.wallId, upper).filter(
    (s) => s.id !== cab.id && !(s.from < right - TINY && s.to > left + TINY),
  );

  let next: Neighbour = { gap: Math.max(0, status.endsAt - right), name: null, kind: 'wall' };
  for (const s of others) {
    if (s.from < right - TINY) continue;
    const gap = Math.max(0, s.from - right);
    if (gap < next.gap || (next.kind === 'wall' && gap <= next.gap)) next = { gap, name: s.name, kind: s.kind };
  }

  let previous: Neighbour = { gap: Math.max(0, left - status.startsAt), name: null, kind: 'wall' };
  for (const s of others) {
    if (s.to > left + TINY) continue;
    const gap = Math.max(0, left - s.to);
    if (gap < previous.gap || (previous.kind === 'wall' && gap <= previous.gap)) {
      previous = { gap, name: s.name, kind: s.kind };
    }
  }

  return { previous, next };
}

/**
 * Plain-words problems with a run: units running into something that holds
 * its place, or the run going past the end of the wall. Used to warn after
 * an insert or a replace rather than leave the run quietly overlapping.
 */
export function runProblems(project: RunProject, wallId: string, upper: boolean): string[] {
  const out: string[] = [];
  const status = runStatus(project, wallId, upper);
  const spans = runOccupancy(project, wallId, upper);
  if (spans.length === 0) return out;

  const ids = new Set(project.cabinets.map((c) => c.id));
  // The microwave under its bridge, or a bridge riding its appliance, share
  // their stretch of wall on purpose.
  const sharesBay = (a: RunSpan, b: RunSpan) => {
    const ca = project.cabinets.find((c) => c.id === a.id);
    const cb = project.cabinets.find((c) => c.id === b.id);
    return ca?.overAppliance === b.id || cb?.overAppliance === a.id;
  };

  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i];
      const b = spans[j];
      if (b.from >= a.to - TINY) break;
      if (sharesBay(a, b)) continue;
      // Two appliances stacked over each other are not this run's problem.
      if (!ids.has(a.id) && !ids.has(b.id)) continue;
      const overlap = Math.min(a.to, b.to) - b.from;
      if (overlap <= TINY) continue;
      out.push(`${a.name} and ${b.name} overlap by ${fmt(overlap)}".`);
    }
  }

  const end = Math.max(...spans.map((s) => s.to));
  if (end > status.endsAt + TINY) {
    out.push(`The ${upper ? 'wall' : 'base'} run goes ${fmt(end - status.endsAt)}" past the end of the wall.`);
  }
  return out;
}
