import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useProject } from '../../store/useProject';
import { DesignerScene } from '../designer/Designer3D';
import { partForCabinet } from '../../domain/customDesign';

/**
 * The designer's 3D scene, rendered without a browser. This is how the 3D
 * side is checked at all: the cloud browser used to look at the live site
 * has no graphics, so these are the only eyes on it.
 */

function designed() {
  const st = useProject.getState();
  st.newProject('Designer 3D');
  st.setActiveWall(st.project.room.walls[0].id);
  st.addCabinet('custom-base');
  const p = useProject.getState().project;
  return { project: p, cabinet: p.cabinets[0] };
}

const noop = () => {};

describe('designer 3D scene', () => {
  it('draws a box for every part, in the parts own place', async () => {
    const { project, cabinet } = designed();
    const r = await ReactThreeTestRenderer.create(
      <DesignerScene
        cabinet={cabinet}
        project={project}
        parts={cabinet.design!.parts}
        selectedId={null}
        mode="translate"
        snap={1 / 16}
        showFronts
        onSelect={noop}
        onPreview={noop}
        onCommit={noop}
      />,
    );
    const meshes = r.scene.findAll((n) => n.type === 'Mesh');
    expect(meshes).toHaveLength(cabinet.design!.parts.length);
    const right = cabinet.design!.parts.find((p) => p.name === 'Right side')!;
    const m = meshes.find((n) => n.props.name === right.id)!;
    expect((m.props.position as number[])[0]).toBeCloseTo((right.x + right.w / 2) / 12);
  });

  it('hides fronts when asked and draws the picked part on its own', async () => {
    const st = useProject.getState();
    const { cabinet } = designed();
    st.updateDesign(cabinet.id, (ps) => [
      ...ps,
      { ...ps[0], id: 'door', name: 'Door', kind: 'door', z: 24, w: 24, h: 30, d: 0.75 },
    ]);
    const p = useProject.getState().project;
    const cab = p.cabinets[0];
    const r = await ReactThreeTestRenderer.create(
      <DesignerScene
        cabinet={cab}
        project={p}
        parts={cab.design!.parts}
        selectedId={null}
        mode="translate"
        snap={1 / 16}
        showFronts={false}
        onSelect={noop}
        onPreview={noop}
        onCommit={noop}
      />,
    );
    const names = r.scene.findAll((n) => n.type === 'Mesh').map((n) => n.props.name);
    expect(names).not.toContain('door');
    expect(names).toHaveLength(cab.design!.parts.length - 1);
  });

  it('draws a divider notched around the stretchers', async () => {
    const st = useProject.getState();
    const { cabinet } = designed();
    const divider = { ...partForCabinet('divider', cabinet, 0.75), id: 'div' };
    st.updateDesign(cabinet.id, (ps) => [...ps, divider]);
    const p = useProject.getState().project;
    const cab = p.cabinets[0];
    const r = await ReactThreeTestRenderer.create(
      <DesignerScene
        cabinet={cab}
        project={p}
        parts={cab.design!.parts}
        selectedId={null}
        mode="translate"
        snap={1 / 16}
        showFronts
        onSelect={noop}
        onPreview={noop}
        onCommit={noop}
      />,
    );
    const m = r.scene.findAll((n) => n.type === 'Mesh').find((n) => n.props.name === 'div')!;
    const geo = (m.instance as unknown as { geometry: { type: string; attributes: { position: { count: number } } } }).geometry;
    // A notched outline pushed through, not a plain box.
    expect(geo.type).toBe('BufferGeometry');
    expect(geo.attributes.position.count).toBeGreaterThan(24);
  });
});
