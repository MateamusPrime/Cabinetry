import type { Axis, CornerNotch } from './types';

/**
 * The outline of a rectangular panel with notches cut from its corners.
 *
 * The panel runs 0..U one way and 0..V the other. The outline goes round
 * anticlockwise from the (0, 0) corner, and each notched corner is replaced
 * by the three points that step in around the notch. A notch is held a hair
 * short of the full size so a slip never cuts the panel in two.
 */
export function notchedOutline(U: number, V: number, notches: CornerNotch[]): [number, number][] {
  const at = (uEnd: 'min' | 'max', vEnd: 'min' | 'max') => {
    let u = 0;
    let v = 0;
    for (const n of notches) {
      if (n.uEnd !== uEnd || n.vEnd !== vEnd) continue;
      u = Math.max(u, n.u);
      v = Math.max(v, n.v);
    }
    const tiny = 1 / 64;
    u = Math.min(u, U - tiny);
    v = Math.min(v, V - tiny);
    return u > 1e-6 && v > 1e-6 ? { u, v } : null;
  };
  const out: [number, number][] = [];
  const a = at('min', 'min');
  if (a) out.push([0, a.v], [a.u, a.v], [a.u, 0]);
  else out.push([0, 0]);
  const b = at('max', 'min');
  if (b) out.push([U - b.u, 0], [U - b.u, b.v], [U, b.v]);
  else out.push([U, 0]);
  const c = at('max', 'max');
  if (c) out.push([U, V - c.v], [U - c.u, V - c.v], [U - c.u, V]);
  else out.push([U, V]);
  const d = at('min', 'max');
  if (d) out.push([d.u, V], [d.u, V - d.v], [0, V - d.v]);
  else out.push([0, V]);
  return out;
}

/**
 * The two directions across the face of a panel whose thickness runs along
 * `thick`, in the order that keeps (u, v, thick) a right-handed set, so a
 * shape drawn in (u, v) and pushed out along `thick` faces the right way.
 */
export function faceAxes(thick: Axis): { u: Axis; v: Axis } {
  if (thick === 'x') return { u: 'y', v: 'z' };
  if (thick === 'y') return { u: 'z', v: 'x' };
  return { u: 'x', v: 'y' };
}

const END_WORD: Record<Axis, { min: string; max: string }> = {
  x: { min: 'left', max: 'right' },
  y: { min: 'bottom', max: 'top' },
  z: { min: 'back', max: 'front' },
};

/** "top front", the corner a notch is at in the room's terms. */
export function cornerWords(u: Axis, uEnd: 'min' | 'max', v: Axis, vEnd: 'min' | 'max'): string {
  // Up and down reads first: "top front", not "front top".
  const words = [
    { a: u, w: END_WORD[u][uEnd] },
    { a: v, w: END_WORD[v][vEnd] },
  ].sort((p, q) => (p.a === 'y' ? -1 : q.a === 'y' ? 1 : p.a === 'x' ? -1 : 1));
  return words.map((x) => x.w).join(' ');
}
