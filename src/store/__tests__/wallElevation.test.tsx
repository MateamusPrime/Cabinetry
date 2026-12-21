// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useProject } from '../useProject';
import { wallElevation } from '../../domain/wallElevation';
import { WallElevationView } from '../../components/WallElevationView';

/** The wall drawn front-on and to scale in the design view's left panel. */

const st = () => useProject.getState();
const wallId = () => st().project.room.walls[0].id;
const lastCab = () => st().project.cabinets.at(-1)!;

function emptyWall() {
  localStorage.clear();
  st().newProject('Wall elevation');
  st().applyRoomShape('singleWall', 168);
  st().update((p) => {
    p.cabinets = [];
    p.appliances = [];
    p.windows = [];
  });
  st().setActiveWall(wallId());
  st().select(null);
}

function addRun(...presets: string[]): string[] {
  return presets.map((key) => {
    st().select(null);
    st().addCabinet(key);
    return lastCab().id;
  });
}

beforeEach(emptyWall);
afterEach(cleanup);

describe('wallElevation', () => {
  it('lays each unit along the wall at its own width and height', () => {
    const [a, b] = addRun('base-1door', 'base-2door');
    st().select(null);
    st().addAppliance('dw-24');
    const elev = wallElevation(st().project, wallId())!;

    expect(elev.length).toBeCloseTo(168, 3);
    const A = elev.items.find((i) => i.id === a)!;
    const B = elev.items.find((i) => i.id === b)!;
    const cabA = st().project.cabinets.find((c) => c.id === a)!;
    expect(A.from).toBeCloseTo(cabA.along ?? 0, 3);
    expect(A.to - A.from).toBeCloseTo(cabA.width, 3);
    expect(A.y0).toBe(0);
    expect(A.y1).toBeCloseTo(cabA.height, 3);
    expect(B.from).toBeCloseTo(A.to, 3);
    expect(elev.items.some((i) => i.kind === 'appliance')).toBe(true);
  });

  it('marks the open space at the end of the base run', () => {
    addRun('base-1door', 'base-2door');
    const elev = wallElevation(st().project, wallId())!;
    const used = st().project.cabinets.reduce((s, c) => s + c.width, 0);
    const gap = elev.gaps.find((g) => !g.upper)!;

    expect(gap.from).toBeCloseTo(used, 3);
    expect(gap.to).toBeCloseTo(168, 3);
    expect(elev.over).toEqual([]);
  });

  it('notes a run that is longer than the wall', () => {
    const [a] = addRun('base-1door');
    st().updateCabinet(a, { width: 180 });
    const elev = wallElevation(st().project, wallId())!;
    expect(elev.over[0].upper).toBe(false);
    expect(elev.over[0].by).toBeCloseTo(12, 3);
  });

  it('puts windows in at their sill height', () => {
    st().addWindow();
    const w = st().project.windows[0];
    const item = wallElevation(st().project, wallId())!.items.find((i) => i.id === w.id)!;
    expect(item.kind).toBe('window');
    expect(item.y0).toBeCloseTo(w.sillHeight, 3);
    expect(item.to - item.from).toBeCloseTo(w.width, 3);
  });
});

describe('WallElevationView', () => {
  it('draws every unit, says how much is open and selects what you click', () => {
    const [a, b] = addRun('base-1door', 'base-2door');
    st().select(null);
    const used = st().project.cabinets.reduce((s, c) => s + c.width, 0);

    render(<WallElevationView wallId={wallId()} />);
    const drawing = screen.getByRole('group', { name: /Wall 1 elevation/ });
    const units = within(drawing).getAllByRole('button');
    expect(units).toHaveLength(2);
    expect(screen.getByText(new RegExp(`^${168 - used}" open on the base run$`))).toBeTruthy();

    const nameB = st().project.cabinets.find((c) => c.id === b)!.name;
    fireEvent.click(within(drawing).getByRole('button', { name: new RegExp(`^${nameB},`) }));
    expect(st().selectedCabinetId).toBe(b);
    expect(
      within(drawing).getByRole('button', { name: new RegExp(`^${nameB},`) }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(st().selectedCabinetId).not.toBe(a);
  });

  it('says the run is too long when it is', () => {
    const [a] = addRun('base-1door');
    st().updateCabinet(a, { width: 174 });
    render(<WallElevationView wallId={wallId()} />);
    expect(screen.getByText('Base run is 6" too long')).toBeTruthy();
  });
});
