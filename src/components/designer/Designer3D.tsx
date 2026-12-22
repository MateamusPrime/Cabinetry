import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Edges, OrbitControls, TransformControls } from '@react-three/drei';
import * as THREE from 'three';
import type { Cabinet, CustomPart, Project } from '../../domain/types';
import { buildCabinetGeometry, type Box3D } from '../../domain/geometry';
import { MIN_PART_SIZE, partAxes, partNotches, snapTo } from '../../domain/customDesign';
import { PanelGeometry } from '../NotchedGeometry';

/**
 * The designer's 3D view. Click a part to pick it, then drag the arrows to
 * move it or, in Resize, the handles to change its size. Distances snap to
 * the designer's step. Everything here is drawn in feet, like the room view.
 */
const S = 1 / 12;

/**
 * A flat part drawn to its plan outline instead of its box, such as a
 * squaring brace with its ends cut at 45°. Centred on its own thickness, so
 * the mesh sits at the part's height with x and z taken from the outline.
 */
function FlatOutline({ polygon, thickness }: { polygon: [number, number][]; thickness: number }) {
  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(polygon[0][0], polygon[0][1]);
    for (let i = 1; i < polygon.length; i++) shape.lineTo(polygon[i][0], polygon[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, thickness / 2, 0);
    geo.scale(S, S, S);
    return geo;
  }, [polygon, thickness]);
  return <primitive object={geometry} attach="geometry" />;
}

export type GizmoMode = 'translate' | 'scale';

/** A part moved or resized by the gizmo, worked out from the mesh it drives. */
export function partFromMesh(
  part: CustomPart,
  mesh: { position: { x: number; y: number; z: number }; scale: { x: number; y: number; z: number } },
  yBase: number,
  snap: number,
): CustomPart {
  // Distances moved land on the snap, not the positions, so a part keeps
  // its relation to whatever odd measurement it started from.
  const grow = (size: number, scale: number) => Math.max(MIN_PART_SIZE, size + snapTo(size * scale - size, snap));
  const w = grow(part.w, mesh.scale.x);
  const h = grow(part.h, mesh.scale.y);
  const d = grow(part.d, mesh.scale.z);
  const x0 = mesh.position.x / S - w / 2;
  const y0 = mesh.position.y / S - yBase - h / 2;
  const z0 = mesh.position.z / S - d / 2;
  return {
    ...part,
    x: part.x + snapTo(x0 - part.x, snap),
    y: part.y + snapTo(y0 - part.y, snap),
    z: part.z + snapTo(z0 - part.z, snap),
    w,
    h,
    d,
  };
}

function SelectedPart({
  part,
  profile,
  color,
  yBase,
  mode,
  snap,
  onPreview,
  onCommit,
}: {
  part: CustomPart;
  profile?: Box3D['profile'];
  color: string;
  yBase: number;
  mode: GizmoMode;
  snap: number;
  onPreview: (p: CustomPart | null) => void;
  onCommit: (p: CustomPart) => void;
}) {
  const [mesh, setMesh] = useState<THREE.Mesh | null>(null);
  const start = useRef<CustomPart>(part);
  useEffect(() => {
    start.current = part;
  }, [part]);
  return (
    <>
      <mesh
        ref={setMesh}
        name={part.id}
        position={[(part.x + part.w / 2) * S, (yBase + part.y + part.h / 2) * S, (part.z + part.d / 2) * S]}
        castShadow
      >
        <PanelGeometry size={[part.w, part.h, part.d]} profile={profile} scale={S} />
        <meshStandardMaterial color={new THREE.Color(color).lerp(new THREE.Color('#f0b970'), 0.4)} emissive="#3a2a10" />
        <Edges color="#1f6f4a" />
      </mesh>
      {mesh && (
        <TransformControls
          object={mesh}
          mode={mode}
          onObjectChange={() => onPreview(partFromMesh(start.current, mesh, yBase, snap))}
          onMouseUp={() => {
            const next = partFromMesh(start.current, mesh, yBase, snap);
            mesh.scale.set(1, 1, 1);
            onPreview(null);
            onCommit(next);
          }}
        />
      )}
    </>
  );
}

interface SceneProps {
  cabinet: Cabinet;
  project: Project;
  parts: CustomPart[];
  selectedId: string | null;
  mode: GizmoMode;
  snap: number;
  showFronts: boolean;
  onSelect: (id: string | null) => void;
  onPreview: (p: CustomPart | null) => void;
  onCommit: (p: CustomPart) => void;
}

function sceneFrame(cabinet: Cabinet) {
  const yBase = cabinet.mountHeight ?? (cabinet.type === 'wall' ? 54 : 0);
  return {
    yBase,
    cx: (cabinet.width / 2) * S,
    cy: (yBase + cabinet.height / 2) * S,
    cz: (cabinet.depth / 2) * S,
    span: Math.max(cabinet.width, cabinet.height, cabinet.depth) * S,
  };
}

/** What the designer draws: the parts, the picked one with its gizmo, a grid. */
export function DesignerScene({
  cabinet,
  project,
  parts,
  selectedId,
  mode,
  snap,
  showFronts,
  onSelect,
  onPreview,
  onCommit,
}: SceneProps) {
  // Drawn in its own space at the origin, not where it stands in the room.
  const local: Cabinet = useMemo(
    () => ({ ...cabinet, x: 0, z: 0, rotation: 0, design: { parts } }),
    [cabinet, parts],
  );
  const { yBase, cx, cz } = sceneFrame(cabinet);
  const boxes = useMemo(() => buildCabinetGeometry(local, project, { showDoors: true }), [local, project]);
  const selected = parts.find((p) => p.id === selectedId) ?? null;
  // A drawer front's box carries the front's id so a click on it picks the
  // front, but it is not the part being moved, so it stays drawn.
  const selBox = boxes.find((b) => b.partId === selectedId && b.role !== 'drawerBox');
  const selectedProfile = useMemo(() => {
    if (!selected) return undefined;
    const notches = partNotches(selected, parts);
    return notches.length ? { thick: partAxes(selected).thick, notches: notches.map((n) => n.notch) } : undefined;
  }, [selected, parts]);

  return (
    <>
      <gridHelper args={[20, 80, '#a9b0a6', '#d3d7d0']} position={[cx, (yBase > 0 ? yBase : 0) * S - 0.001, cz]} />

      {boxes.map((b) => {
        if (b.partId === selectedId && b.role !== 'drawerBox') return null;
        const isFront = b.role === 'door' || b.role === 'drawerFront';
        if (isFront && !showFronts) return null;
        return (
          <mesh
            key={b.key}
            name={b.partId}
            position={b.polygon ? [0, b.pos[1] * S, 0] : [b.pos[0] * S, b.pos[1] * S, b.pos[2] * S]}
            castShadow
            receiveShadow
            onClick={(e) => {
              e.stopPropagation();
              onSelect(b.partId ?? null);
            }}
          >
            {b.polygon ? (
              <FlatOutline polygon={b.polygon} thickness={b.size[1]} />
            ) : (
              <PanelGeometry size={b.size} profile={b.profile} scale={S} />
            )}
            <meshStandardMaterial
              color={b.color}
              roughness={isFront ? 0.45 : 0.72}
              transparent={isFront && !!selectedId}
              opacity={isFront && selectedId ? 0.55 : 1}
            />
            <Edges color="#5a5a52" threshold={15} />
          </mesh>
        );
      })}

      {selected && (
        <SelectedPart
          key={`${selected.id}-${mode}`}
          part={selected}
          profile={selectedProfile}
          color={selBox?.color ?? '#d8c19b'}
          yBase={yBase}
          mode={mode}
          snap={snap}
          onPreview={onPreview}
          onCommit={onCommit}
        />
      )}
    </>
  );
}

export default function Designer3D(props: SceneProps) {
  const { cabinet, onSelect } = props;
  const { cx, cy, cz, span } = sceneFrame(cabinet);
  return (
    <Canvas
      dpr={[1, 1.5]}
      shadows
      camera={{ position: [cx + span * 1.1, cy + span * 0.6, cz + span * 1.6], fov: 40 }}
      onPointerMissed={() => onSelect(null)}
    >
      <color attach="background" args={['#eef0ec']} />
      <ambientLight intensity={0.5} />
      <hemisphereLight args={['#dfe6ef', '#4a4136', 0.8]} />
      <directionalLight position={[8, 14, 10]} intensity={1.3} castShadow />
      <directionalLight position={[-8, 6, -4]} intensity={0.4} />
      <DesignerScene {...props} />
      <OrbitControls makeDefault target={[cx, cy, cz]} minDistance={0.5} maxDistance={30} />
    </Canvas>
  );
}
