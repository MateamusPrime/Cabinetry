import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { notchedPanelGeometry } from '../NotchedGeometry';

describe('notched panel geometry', () => {
  it('fills the same box as the plain panel, centred on the origin, with the corner cut away', () => {
    // A divider: 3/4" thick side to side, 30" tall, 23" deep, notched 3/4" x 4" at the top front.
    const geo = notchedPanelGeometry([0.75, 30, 23], { thick: 'x', notches: [{ uEnd: 'max', vEnd: 'max', u: 0.75, v: 4 }] });
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    expect(bb.min.x).toBeCloseTo(-0.375);
    expect(bb.max.x).toBeCloseTo(0.375);
    expect(bb.min.y).toBeCloseTo(-15);
    expect(bb.max.y).toBeCloseTo(15);
    expect(bb.min.z).toBeCloseTo(-11.5);
    expect(bb.max.z).toBeCloseTo(11.5);

    // No face sits inside the notch: top front corner, above 14.25 and in front of 7.5.
    const pos = geo.getAttribute('position');
    const tri = new THREE.Triangle();
    const c = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      tri.set(
        new THREE.Vector3().fromBufferAttribute(pos, i),
        new THREE.Vector3().fromBufferAttribute(pos, i + 1),
        new THREE.Vector3().fromBufferAttribute(pos, i + 2),
      );
      tri.getMidpoint(c);
      expect(c.y > 14.25 + 1e-6 && c.z > 7.5 + 1e-6).toBe(false);
    }
  });

  it('faces outward, so the lighting and edges read right', () => {
    const geo = notchedPanelGeometry([20, 0.75, 10], { thick: 'y', notches: [{ uEnd: 'min', vEnd: 'min', u: 2, v: 2 }] });
    const pos = geo.getAttribute('position');
    const tri = new THREE.Triangle();
    const n = new THREE.Vector3();
    const c = new THREE.Vector3();
    let outward = 0;
    let inward = 0;
    for (let i = 0; i < pos.count; i += 3) {
      tri.set(
        new THREE.Vector3().fromBufferAttribute(pos, i),
        new THREE.Vector3().fromBufferAttribute(pos, i + 1),
        new THREE.Vector3().fromBufferAttribute(pos, i + 2),
      );
      tri.getNormal(n);
      tri.getMidpoint(c);
      // The top and bottom faces point away from the middle of the panel.
      if (Math.abs(n.y) > 0.9) {
        if (Math.sign(n.y) === Math.sign(c.y)) outward++;
        else inward++;
      }
    }
    expect(outward).toBeGreaterThan(0);
    expect(inward).toBe(0);
  });
});
