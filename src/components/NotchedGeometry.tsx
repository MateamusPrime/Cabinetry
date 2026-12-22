import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Axis, CornerNotch } from '../domain/types';
import { faceAxes, notchedOutline } from '../domain/notches';

const IDX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

/**
 * A panel with corners cut out of it, centred on the origin like a
 * boxGeometry of the same size. The notched outline is drawn across the
 * panel's face and pushed through its thickness.
 */
export function notchedPanelGeometry(
  size: [number, number, number],
  profile: { thick: Axis; notches: CornerNotch[] },
  scale = 1,
): THREE.BufferGeometry {
  const { u, v } = faceAxes(profile.thick);
  const U = size[IDX[u]];
  const V = size[IDX[v]];
  const T = size[IDX[profile.thick]];
  const pts = notchedOutline(U, V, profile.notches);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const extruded = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false });
  const src = extruded.getAttribute('position');
  const pos = new Float32Array(src.count * 3);
  // (u, v, thick) is a right-handed set, so the faces keep their winding.
  for (let i = 0; i < src.count; i++) {
    pos[i * 3 + IDX[u]] = (src.getX(i) - U / 2) * scale;
    pos[i * 3 + IDX[v]] = (src.getY(i) - V / 2) * scale;
    pos[i * 3 + IDX[profile.thick]] = (src.getZ(i) - T / 2) * scale;
  }
  extruded.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * The geometry for one drawn part: a plain box, or the notched outline when
 * the part has corners cut out of it. Goes inside a <mesh>.
 */
export function PanelGeometry({
  size,
  profile,
  scale,
}: {
  size: [number, number, number];
  profile?: { thick: Axis; notches: CornerNotch[] };
  scale: number;
}) {
  const key = profile ? JSON.stringify([size, profile]) : '';
  const geo = useMemo(
    () => (profile ? notchedPanelGeometry(size, profile, scale) : null),
    [key, scale],
  );
  useEffect(() => () => geo?.dispose(), [geo]);
  if (!geo) return <boxGeometry args={[size[0] * scale, size[1] * scale, size[2] * scale]} />;
  return <primitive object={geo} attach="geometry" />;
}
