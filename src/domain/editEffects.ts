import type { Project } from './types';
import { runStatus } from './geometry';
import { computeEstimate } from './estimate';

/**
 * What a size edit did to the job, told as before and after.
 *
 * Changing one cabinet's width moves everything after it along the wall,
 * eats into (or gives back) the open space at the end of the run, and changes
 * the price. Those knock-on effects are what a shop actually needs to check,
 * so the cabinet panel shows them next to the edit instead of leaving you to
 * find them on the plan and the estimate.
 */
export interface EditEffects {
  /** Size fields that changed on the edited cabinet. */
  sizes: { label: 'Width' | 'Height' | 'Depth'; from: number; to: number }[];
  /** Open space at the end of this cabinet's run on its wall. */
  open?: { wallLabel: string; from: number; to: number };
  /** How far the run now runs past the usable wall, when it does. */
  overBy?: number;
  /** Other cabinets on the same wall that moved along it. */
  moved: { id: string; name: string; by: number }[];
  /** Sell price of the edited cabinet. */
  price?: { from: number; to: number };
  /** Client total for the whole job. */
  total?: { from: number; to: number };
}

const EPS = 1 / 64;

export function editEffects(before: Project, after: Project, cabinetId: string): EditEffects | null {
  const was = before.cabinets.find((c) => c.id === cabinetId);
  const now = after.cabinets.find((c) => c.id === cabinetId);
  if (!was || !now) return null;

  const sizes: EditEffects['sizes'] = [];
  if (Math.abs(was.width - now.width) > EPS) sizes.push({ label: 'Width', from: was.width, to: now.width });
  if (Math.abs(was.height - now.height) > EPS) sizes.push({ label: 'Height', from: was.height, to: now.height });
  if (Math.abs(was.depth - now.depth) > EPS) sizes.push({ label: 'Depth', from: was.depth, to: now.depth });
  if (sizes.length === 0) return null;

  const result: EditEffects = { sizes, moved: [] };

  if (now.wallId) {
    const upper = now.type === 'wall';
    const a = runStatus(before, now.wallId, upper);
    const b = runStatus(after, now.wallId, upper);
    const wallLabel = `Wall ${b.wallIndex + 1}`;
    if (Math.abs(a.remaining - b.remaining) > EPS || was.wallId !== now.wallId) {
      result.open = { wallLabel, from: a.remaining, to: b.remaining };
    }
    const over = b.used + b.applianceUsed - b.usable;
    if (over > EPS) result.overBy = over;

    for (const c of after.cabinets) {
      if (c.id === cabinetId || c.wallId !== now.wallId) continue;
      const old = before.cabinets.find((x) => x.id === c.id);
      if (!old || old.wallId !== c.wallId) continue;
      const by = (c.along ?? 0) - (old.along ?? 0);
      if (Math.abs(by) > EPS) result.moved.push({ id: c.id, name: c.name, by });
    }
  }

  const ea = computeEstimate(before);
  const eb = computeEstimate(after);
  const pa = ea.perCabinet.find((p) => p.cabinetId === cabinetId);
  const pb = eb.perCabinet.find((p) => p.cabinetId === cabinetId);
  if (pa && pb) result.price = { from: pa.price, to: pb.price };
  result.total = { from: ea.clientTotal, to: eb.clientTotal };

  return result;
}
