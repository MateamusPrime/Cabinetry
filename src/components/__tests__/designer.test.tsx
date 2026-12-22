// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useProject } from '../../store/useProject';
import { liveLibrary, readLibrary, useCabinetLibrary } from '../../store/cabinetLibrary';
import { libraryKey, makeLibraryCabinet } from '../../domain/cabinetLibrary';
import { designBounds } from '../../domain/customDesign';
import { generateProjectParts } from '../../domain/partsGenerator';
import { DesignerPage } from '../designer/DesignerPage';
import { DesignView2D } from '../designer/DesignViews2D';
import { CabinetEditor } from '../CabinetEditor';
import { MyCabinetsSection } from '../MyCabinets';
import { partFromMesh } from '../designer/Designer3D';

/**
 * The designer and My cabinets, driven the way a person uses them and read
 * back from the store. The 3D view itself needs graphics jsdom doesn't have,
 * so the gizmo's arithmetic is tested on its own and the flat views carry the
 * mouse tests.
 */

const st = () => useProject.getState();
const job = () => st().project;
const sel = () => job().cabinets.find((c) => c.id === st().selectedCabinetId)!;

beforeEach(() => {
  localStorage.clear();
  useCabinetLibrary.setState({ items: {}, cloud: 'local' });
  st().newProject('Designer test');
  st().setActiveWall(job().room.walls[0].id);
});
afterEach(() => cleanup());

describe('starting a design', () => {
  it('adds a from-scratch box at the end of the run and opens the designer', () => {
    st().addCabinet('base-2door');
    st().addCabinet('custom-base');
    expect(st().view).toBe('designer');
    const cab = sel();
    expect(cab.design!.parts.length).toBeGreaterThan(4);
    expect(cab.along).toBeCloseTo(job().cabinets[0].width);
  });

  it('breaks a library cabinet into parts from its panel', () => {
    st().addCabinet('base-door-drawer');
    const doors = () => generateProjectParts(job()).parts.filter((p) => p.category === 'door').reduce((a, p) => a + p.qty, 0);
    const before = doors();
    render(<CabinetEditor cabinet={sel()} project={job()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Design it part by part' }));
    expect(st().view).toBe('designer');
    expect(sel().design).toBeDefined();
    expect(doors()).toBe(before);
    // Undo puts the recipe cabinet back.
    act(() => st().undo());
    expect(sel().design).toBeUndefined();
  });

  it('offers a start page when no designed cabinet is picked', () => {
    render(<DesignerPage />);
    fireEvent.click(screen.getByRole('button', { name: 'An upper' }));
    expect(sel().type).toBe('wall');
    expect(sel().design).toBeDefined();
  });
});

describe('the designer page', () => {
  function open() {
    st().addCabinet('custom-base');
    return render(<DesignerPage />);
  }

  it('adds a part where it belongs and grows the cut list', () => {
    open();
    const count = sel().design!.parts.length;
    fireEvent.change(screen.getByLabelText('Kind of part'), { target: { value: 'shelf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(sel().design!.parts).toHaveLength(count + 1);
    const shelf = sel().design!.parts.at(-1)!;
    expect(shelf.kind).toBe('shelf');
    expect(generateProjectParts(job()).parts.some((p) => p.name === shelf.name && p.category === 'shelf')).toBe(true);
  });

  it('adds a frame piece at the face frame thickness and fixes drawn-off parts in one click', () => {
    st().updateDefaults({ construction: 'faceFrame' });
    st().addCabinet('base-1door');
    st().updateCabinet(sel().id, { faceMaterialId: 'lbr-poplar-44' });
    st().convertToDesign(sel().id);
    st().updateDesign(
      sel().id,
      (ps) => ps.map((p) => (p.kind === 'faceFrameRail' ? { ...p, z: p.z + p.d - 13 / 16, d: 13 / 16 } : p)),
      null,
    );
    const view = render(<DesignerPage />);
    fireEvent.change(screen.getByLabelText('Kind of part'), { target: { value: 'faceFrameStile' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const added = sel().design!.parts.at(-1)!;
    expect(Math.min(added.w, added.h, added.d)).toBeCloseTo(0.75);

    const side = view.container.querySelector('.designer-side.right') as HTMLElement;
    fireEvent.click(within(side).getByRole('button', { name: /^Match material thickness/ }));
    const rails = sel().design!.parts.filter((p) => p.kind === 'faceFrameRail');
    expect(rails.length).toBeGreaterThan(0);
    for (const r of rails) expect(r.d).toBeCloseTo(0.75);
    expect(within(side).queryByRole('button', { name: /^Match material thickness/ })).toBeNull();
  });

  it('edits the picked part by its numbers, and the cabinet takes the new size', () => {
    const view = open();
    const left = sel().design!.parts.find((p) => p.name === 'Left side')!;
    fireEvent.click(within(view.container.querySelector('.designer-parts') as HTMLElement).getByText('Left side'));
    const inspector = view.container.querySelector('.designer-side.right') as HTMLElement;
    const height = [...inspector.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent === 'Height')!;
    const input = height.querySelector('input')!;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.blur(input);
    expect(sel().design!.parts.find((p) => p.id === left.id)!.h).toBe(40);
    expect(sel().height).toBe(40);
  });

  it('duplicates, mirrors and deletes the picked part, and undo brings it back', () => {
    const view = open();
    const list = view.container.querySelector('.designer-parts') as HTMLElement;
    fireEvent.click(within(list).getByText('Bottom'));
    const n = sel().design!.parts.length;
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(sel().design!.parts).toHaveLength(n + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Mirror' }));
    expect(sel().design!.parts).toHaveLength(n + 2);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(sel().design!.parts).toHaveLength(n + 1);
    act(() => st().undo());
    expect(sel().design!.parts).toHaveLength(n + 2);
  });

  it('nudges the picked part with the arrow keys', () => {
    const view = open();
    fireEvent.click(within(view.container.querySelector('.designer-parts') as HTMLElement).getByText('Bottom'));
    const bottom = sel().design!.parts.find((p) => p.name === 'Bottom')!;
    fireEvent.keyDown(window, { key: 'ArrowUp', shiftKey: true });
    expect(sel().design!.parts.find((p) => p.id === bottom.id)!.y).toBe(bottom.y + 1);
  });

  it('keeps working when 3D graphics are missing', () => {
    const view = open();
    expect(view.container.querySelectorAll('svg.design-view')).toHaveLength(3);
  });
});

describe('flat views', () => {
  it('shows the toe notch cut out of the sides in the side view', () => {
    st().addCabinet('base-1door');
    st().convertToDesign(sel().id);
    const parts = sel().design!.parts;
    const props = { parts, selectedId: null, snap: 1 / 16, onSelect: () => {}, onPreview: () => {}, onCommit: () => {} };
    const side = render(<DesignView2D view="side" {...props} />);
    const notched = side.container.querySelectorAll('polygon.design-part');
    expect(notched).toHaveLength(2);
    // Six corners: a rectangle with one corner stepped in.
    expect(notched[0].getAttribute('points')!.split(' ')).toHaveLength(6);
    side.unmount();
    // From the front the side is seen on edge, so it stays a plain rectangle.
    const front = render(<DesignView2D view="front" {...props} />);
    expect(front.container.querySelectorAll('polygon.design-part')).toHaveLength(0);
  });

  it('drags a part and resizes it from an edge, on the snap', () => {
    st().addCabinet('custom-base');
    const parts = sel().design!.parts;
    const shelf = { ...parts[2], id: 'shelf', name: 'Shelf' };
    let committed: typeof shelf | null = null;
    const view = render(
      <DesignView2D
        view="front"
        parts={[...parts, shelf]}
        selectedId="shelf"
        snap={1 / 4}
        magnet={false}
        onSelect={() => {}}
        onPreview={() => {}}
        onCommit={(p) => (committed = p as typeof shelf)}
      />,
    );
    const svg = view.container.querySelector('svg')!;
    const rects = [...view.container.querySelectorAll('rect.design-part')];
    const target = rects[rects.length - 1];
    // jsdom has no screen transform, so screen pixels read as inches here.
    fireEvent.pointerDown(target, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 12.1, clientY: 7, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 12.1, clientY: 7, pointerId: 1 });
    expect(committed!.x).toBe(shelf.x + 2);
    // Screen up is up in the front view.
    expect(committed!.y).toBe(shelf.y + 3);

    const handles = view.container.querySelectorAll('rect.design-handle');
    expect(handles).toHaveLength(4);
    fireEvent.pointerDown(handles[1], { clientX: 0, clientY: 0, pointerId: 2 });
    fireEvent.pointerUp(svg, { clientX: 1.5, clientY: 0, pointerId: 2 });
    expect(committed!.w).toBe(shelf.w + 1.5);
    expect(committed!.x).toBe(shelf.x);
  });
});

describe('the 3D gizmo', () => {
  it('turns a moved and scaled mesh back into a part on the snap', () => {
    const part = { ...useProject.getState().project.cabinets[0]?.design?.parts[0], id: 'p', name: 'P', kind: 'shelf' as const, x: 1, y: 10, z: 0, w: 22, h: 0.75, d: 12, slot: 'box' as const, grain: 'x' as const, edges: 'front' as const };
    const S = 1 / 12;
    const mesh = {
      position: { x: (1 + 11 + 2.02) * S, y: (10 + 0.375 + 4) * S, z: 6 * S },
      scale: { x: 1.5, y: 1, z: 1 },
    };
    const next = partFromMesh(part, mesh, 4, 1 / 16);
    expect(next.w).toBe(33);
    expect(next.y).toBe(10);
    // Centre moved 2.02" and the part grew 11": the start moves by a snapped -3.48".
    expect(next.x).toBe(1 - 3.5);
  });
});

describe('My cabinets', () => {
  it('saves a cabinet from its panel and adds it to another job', () => {
    st().addCabinet('base-door-drawer');
    st().updateCabinet(sel().id, { width: 27 });
    render(<CabinetEditor cabinet={sel()} project={job()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save to My cabinets' }));
    fireEvent.change(screen.getByLabelText('Name it for the add list'), { target: { value: 'Wide drawer base' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const saved = liveLibrary(readLibrary());
    expect(saved.map((s) => s.name)).toEqual(['Wide drawer base']);

    st().newProject('Next job');
    st().setActiveWall(job().room.walls[0].id);
    cleanup();
    render(<MyCabinetsSection filter="all" canAdd={() => true} onAdd={(k) => st().addAtPlacement(k)} />);
    fireEvent.click(screen.getByRole('button', { name: /Wide drawer base/ }));
    expect(job().cabinets).toHaveLength(1);
    expect(sel()).toMatchObject({ name: 'Wide drawer base', width: 27, doorCount: 2 });
    expect(sel().drawers).toHaveLength(1);
  });

  it('keeps a hand-built design whole through the library, and stretches it when replacing at a set width', () => {
    st().addCabinet('custom-base');
    const designed = sel();
    useCabinetLibrary.getState().save(makeLibraryCabinet(designed, 'Open bookcase'));
    const id = liveLibrary(readLibrary())[0].id;

    st().addCabinet('base-2door');
    st().updateCabinet(sel().id, { width: 30 });
    const target = sel().id;
    st().replaceCabinet(target, libraryKey(id), true);
    const placed = sel();
    expect(placed.name).toBe('Open bookcase');
    expect(placed.width).toBe(30);
    const b = designBounds(placed.design!.parts)!;
    expect(b.x1 - b.x0).toBeCloseTo(30);
  });

  it('inserts a saved cabinet next to the selected one', () => {
    st().addCabinet('base-2door');
    useCabinetLibrary.getState().save(makeLibraryCabinet(sel(), 'Plain base'));
    const id = liveLibrary(readLibrary())[0].id;
    st().insertCabinet(libraryKey(id), sel().id, 'after');
    expect(job().cabinets.map((c) => c.name)).toEqual(['Base 1', 'Plain base']);
  });

  it('renames and deletes from the add list', () => {
    st().addCabinet('base-2door');
    useCabinetLibrary.getState().save(makeLibraryCabinet(sel(), 'Plain base'));
    render(<MyCabinetsSection filter="all" canAdd={() => true} onAdd={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'Shop base' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(liveLibrary(readLibrary())[0].name).toBe('Shop base');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete "Shop base"' }));
    expect(liveLibrary(readLibrary())).toHaveLength(0);
    // The cabinet already in the job stays.
    expect(job().cabinets).toHaveLength(1);
  });

  it('stretches a designed cabinet when its width is typed in the panel', () => {
    st().addCabinet('custom-base');
    st().updateCabinet(sel().id, { width: 36 });
    const right = sel().design!.parts.find((p) => p.name === 'Right side')!;
    expect(right.x + right.w).toBeCloseTo(36);
  });
});
