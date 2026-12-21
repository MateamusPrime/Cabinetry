// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useProject } from '../useProject';
import { cabinetNeighbours, runGaps, runProblems } from '../../domain/runEdits';
import { CabinetRunTools, presetFitsPlacement } from '../../components/RunTools';
import type { Cabinet } from '../../domain/types';

/**
 * Editing a run in place: inserting next to a cabinet, swapping one for
 * another, and stretching one to close the gap to the next unit.
 */

const st = () => useProject.getState();
const wallId = () => st().project.room.walls[0].id;
const cab = (id: string) => st().project.cabinets.find((c) => c.id === id)!;
const lastCab = () => st().project.cabinets.at(-1)!;

/** A single 168" wall with nothing on it. */
function emptyWall() {
  localStorage.clear();
  st().newProject('Run edits');
  st().applyRoomShape('singleWall', 168);
  st().update((p) => {
    p.cabinets = [];
    p.appliances = [];
  });
  st().setActiveWall(wallId());
  st().select(null);
}

/** Add cabinets at the end of the run, returning their ids in order. */
function addRun(...presets: string[]): string[] {
  return presets.map((key) => {
    st().select(null);
    st().addCabinet(key);
    return lastCab().id;
  });
}

const along = (id: string) => cab(id).along ?? 0;

beforeEach(emptyWall);
afterEach(cleanup);

describe('insert before and after', () => {
  it('puts a cabinet right after the selected one and shifts the rest along', () => {
    const [a, b, c] = addRun('base-1door', 'base-2door', 'base-3drawer');
    const wA = cab(a).width;
    const wB = cab(b).width;
    const cBefore = along(c);

    st().select(a);
    st().insertCabinet('base-1door', a, 'after');
    const added = st().selectedCabinetId!;
    expect(added).not.toBe(a);
    expect(along(added)).toBeCloseTo(along(a) + wA, 4);
    expect(along(b)).toBeCloseTo(along(added) + cab(added).width, 4);
    expect(along(c)).toBeCloseTo(cBefore + cab(added).width, 4);
    // Lands next to its neighbour in the cabinet list too.
    const order = st().project.cabinets.map((x) => x.id);
    expect(order.indexOf(added)).toBe(order.indexOf(a) + 1);
    expect(wB).toBe(cab(b).width);
  });

  it('puts a cabinet right before the selected one', () => {
    const [a, b] = addRun('base-1door', 'base-2door');
    const bBefore = along(b);
    st().insertCabinet('base-3drawer', b, 'before');
    const added = st().selectedCabinetId!;
    expect(along(added)).toBeCloseTo(along(a) + cab(a).width, 4);
    expect(along(b)).toBeCloseTo(bBefore + cab(added).width, 4);
  });

  it('inserting before the first cabinet starts the run with the new one', () => {
    const [a] = addRun('base-1door', 'base-2door');
    st().insertCabinet('base-2door', a, 'before');
    const added = st().selectedCabinetId!;
    expect(along(added)).toBeCloseTo(0, 4);
    expect(along(a)).toBeCloseTo(cab(added).width, 4);
  });

  it('pushes an appliance standing in the run along with the cabinets', () => {
    const [a] = addRun('base-1door');
    st().select(null);
    st().addAppliance('range-30');
    const range = st().project.appliances.at(-1)!;
    const rangeBefore = range.along ?? 0;
    st().insertCabinet('base-2door', a, 'after');
    const after = st().project.appliances.find((x) => x.id === range.id)!;
    expect(after.along ?? 0).toBeCloseTo(rangeBefore + cab(st().selectedCabinetId!).width, 4);
  });

  it('keeps wall cabinets in the wall run', () => {
    const [u] = addRun('wall-2door');
    st().insertCabinet('base-1door', u, 'after');
    // A base preset can't go into the wall run.
    expect(st().project.cabinets).toHaveLength(1);
    st().insertCabinet('wall-1door', u, 'after');
    const added = cab(st().selectedCabinetId!);
    expect(added.type).toBe('wall');
    expect(added.along).toBeCloseTo(along(u) + cab(u).width, 4);
  });

  it('warns, and offers undo, when the run no longer fits the wall', () => {
    const ids = addRun('base-2door', 'base-2door', 'base-2door', 'base-2door', 'base-2door', 'base-2door');
    // 6 x 24" = 144" on a 168" wall: room for one more, not two.
    st().insertCabinet('base-2door', ids[0], 'after');
    expect(st().runNotice).toBeNull();
    st().insertCabinet('base-2door', ids[0], 'after');
    expect(st().runNotice?.messages.join(' ')).toMatch(/past the end of the wall/);
    st().undo();
    expect(runProblems(st().project, wallId(), false)).toEqual([]);
  });

  it('warns when the shift runs into a cabinet that holds its place', () => {
    const [a, b] = addRun('base-2door', 'base-2door');
    // Hold the second where it is with a 24" gap before it.
    st().updateCabinet(b, { pinned: true, along: 48 });
    st().insertCabinet('base-2door', a, 'after');
    expect(st().runNotice).toBeNull();
    st().insertCabinet('base-2door', a, 'after');
    expect(st().runNotice?.messages.join(' ')).toMatch(/overlap by 24/);
  });
});

describe('replace', () => {
  it('swaps the cabinet in place and keeps its width by default', () => {
    const [a, b] = addRun('base-2door', 'base-1door');
    st().updateCabinet(a, { width: 27, finishedLeft: true });
    const bAlong = along(b);
    st().replaceCabinet(a, 'base-3drawer', true);
    const id = st().selectedCabinetId!;
    expect(id).not.toBe(a);
    expect(st().project.cabinets.some((c) => c.id === a)).toBe(false);
    const r = cab(id);
    expect(r.drawers.length).toBe(3);
    expect(r.width).toBe(27);
    expect(r.along).toBe(0);
    expect(r.finishedLeft).toBe(true);
    expect(along(b)).toBe(bAlong);
    expect(st().project.cabinets[0].id).toBe(id);
  });

  it('takes the new width when asked and re-flows the run', () => {
    const [a, b] = addRun('base-2door', 'base-1door');
    st().replaceCabinet(a, 'base-sink', false);
    const r = cab(st().selectedCabinetId!);
    expect(along(b)).toBeCloseTo(r.width, 4);
  });

  it('keeps a wall cabinet’s top in line with the run', () => {
    const [u] = addRun('wall-2door');
    const top = (cab(u).mountHeight ?? 54) + cab(u).height;
    st().replaceCabinet(u, 'wall-open', true);
    const r = cab(st().selectedCabinetId!);
    expect((r.mountHeight ?? 54) + r.height).toBeCloseTo(top, 4);
  });

  it('can be undone in one step', () => {
    const [a] = addRun('base-2door');
    st().replaceCabinet(a, 'base-3drawer', true);
    st().undo();
    expect(st().project.cabinets.map((c) => c.id)).toEqual([a]);
  });
});

describe('stretch to next', () => {
  it('closes the gap between an upper and a held cabinet, like the one before a microwave bridge', () => {
    const [u1, u2, bridge] = addRun('wall-2door', 'wall-2door', 'wall-2door');
    // Hold the third cabinet 6-1/2" past the second, as a bridge over a range would be.
    const at = along(u2) + cab(u2).width + 6.5;
    st().updateCabinet(bridge, { pinned: true, along: at });

    const n = cabinetNeighbours(st().project, u2)!;
    expect(n.next.gap).toBeCloseTo(6.5, 4);
    expect(n.next.name).toBe(cab(bridge).name);
    expect(runGaps(st().project, wallId(), true).map((g) => g.width)).toEqual([6.5]);

    const w = cab(u2).width;
    st().stretchToNeighbour(u2, 'next');
    expect(cab(u2).width).toBe(w + 6.5);
    expect(along(u2) + cab(u2).width).toBeCloseTo(along(bridge), 4);
    // Nothing else moved.
    expect(along(u1)).toBe(0);
    expect(along(bridge)).toBeCloseTo(at, 4);
    expect(runGaps(st().project, wallId(), true)).toEqual([]);
  });

  it('stops at an appliance standing in the run', () => {
    const [a] = addRun('base-2door');
    st().select(null);
    st().addAppliance('range-30');
    const range = st().project.appliances.at(-1)!;
    st().updateAppliance(range.id, { pinned: true, along: 40 });
    const n = cabinetNeighbours(st().project, a)!;
    expect(n.next.kind).toBe('appliance');
    expect(n.next.gap).toBeCloseTo(16, 4);
    st().stretchToNeighbour(a, 'next');
    expect(cab(a).width).toBe(40);
  });

  it('runs to the end of the wall when nothing is after it', () => {
    const [a] = addRun('base-2door');
    const n = cabinetNeighbours(st().project, a)!;
    expect(n.next.kind).toBe('wall');
    st().stretchToNeighbour(a, 'next');
    expect(cab(a).width).toBe(168);
  });

  it('stretches to the previous unit by growing to the left', () => {
    const [a, b] = addRun('base-2door', 'base-2door');
    st().updateCabinet(b, { pinned: true, along: 30 });
    st().stretchToNeighbour(b, 'previous');
    expect(along(b)).toBeCloseTo(24, 4);
    expect(cab(b).width).toBe(30);
    expect(along(a)).toBe(0);
  });

  it('only stretches by whole sixteenths so it never runs into the next unit', () => {
    const [a, b] = addRun('base-2door', 'base-2door');
    st().updateCabinet(b, { pinned: true, along: 24 + 3.07 });
    st().stretchToNeighbour(a, 'next');
    expect(cab(a).width).toBe(27.0625);
    expect(along(a) + cab(a).width).toBeLessThanOrEqual(along(b));
  });

  it('does nothing when the cabinet already touches its neighbour', () => {
    const [a] = addRun('base-2door', 'base-2door');
    st().stretchToNeighbour(a, 'next');
    expect(cab(a).width).toBe(24);
  });

  it('does not count the microwave hung under a bridge as the next unit', () => {
    const [a] = addRun('wall-2door');
    st().select(a);
    st().addAppliance('micro-otr');
    const micro = st().project.appliances.at(-1)!;
    // The microwave hangs under the cabinet, sharing its stretch of wall.
    const n = cabinetNeighbours(st().project, a)!;
    expect(n.next.name).not.toBe(micro.name);
  });
});

describe('placement picker', () => {
  const wallCab = { type: 'wall' } as Cabinet;
  const baseCab = { type: 'base' } as Cabinet;

  it('keeps inserts in the selected cabinet’s own run', () => {
    expect(presetFitsPlacement('wall-1door', 'after', wallCab)).toBe(true);
    expect(presetFitsPlacement('base-1door', 'after', wallCab)).toBe(false);
    expect(presetFitsPlacement('filler-wall', 'replace', wallCab)).toBe(false);
    expect(presetFitsPlacement('tall-pantry', 'before', baseCab)).toBe(true);
    expect(presetFitsPlacement('wall-1door', 'replace', baseCab)).toBe(false);
    expect(presetFitsPlacement('wall-1door', 'end', baseCab)).toBe(true);
    expect(presetFitsPlacement('filler-wall', 'after', baseCab)).toBe(false);
    expect(presetFitsPlacement('filler-base', 'after', baseCab)).toBe(true);
  });

  it('adds wherever the picker points', () => {
    const [a, b] = addRun('base-1door', 'base-2door');
    st().select(a);
    st().setAddPlacement('after');
    st().addAtPlacement('base-3drawer');
    const added = st().selectedCabinetId!;
    expect(along(added)).toBeCloseTo(cab(a).width, 4);
    expect(along(b)).toBeCloseTo(cab(a).width + cab(added).width, 4);

    st().select(null);
    expect(st().addPlacement).toBe('end');
  });
});

describe('run tools in the cabinet editor', () => {
  it('shows the gap to the next unit and closes it with one click', () => {
    const [, u2, bridge] = addRun('wall-2door', 'wall-2door', 'wall-2door');
    st().updateCabinet(bridge, { pinned: true, along: along(u2) + cab(u2).width + 6.5 });
    st().select(u2);
    const w = cab(u2).width;
    const { rerender } = render(<CabinetRunTools cabinet={cab(u2)} project={st().project} />);
    const btn = screen.getByRole('button', { name: /Stretch to next \(\+6 1\/2"\)/ });
    fireEvent.click(btn);
    rerender(<CabinetRunTools cabinet={cab(u2)} project={st().project} />);
    expect(cab(u2).width).toBe(w + 6.5);
    expect(screen.getByRole('button', { name: /Stretch to next/ })).toHaveProperty('disabled', true);
  });

  it('offers the presets that fit once Insert after is picked', () => {
    const [a] = addRun('wall-2door');
    st().select(a);
    render(<CabinetRunTools cabinet={cab(a)} project={st().project} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert after' }));
    cleanup();
    render(<CabinetRunTools cabinet={cab(a)} project={st().project} />);
    const select = screen.getByLabelText('Insert after') as HTMLSelectElement;
    const labels = Array.from(select.options).map((o) => o.text);
    expect(labels.some((l) => l.startsWith('Wall'))).toBe(true);
    expect(labels.some((l) => l.startsWith('Base'))).toBe(false);
    fireEvent.change(select, { target: { value: 'wall-1door' } });
    expect(st().project.cabinets).toHaveLength(2);
  });
});
