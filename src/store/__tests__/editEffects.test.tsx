// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useProject } from '../useProject';
import { editEffects } from '../../domain/editEffects';
import { EditEffectCard } from '../../components/EditEffect';

/** The before-and-after card under a cabinet's size fields. */

const st = () => useProject.getState();
const wallId = () => st().project.room.walls[0].id;
const lastCab = () => st().project.cabinets.at(-1)!;

function emptyWall() {
  localStorage.clear();
  st().newProject('Edit effects');
  st().applyRoomShape('singleWall', 168);
  st().update((p) => {
    p.cabinets = [];
    p.appliances = [];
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

describe('editEffects', () => {
  it('reports the open space, the cabinets that slid along and the price', () => {
    const [a, b, c] = addRun('base-1door', 'base-2door', 'base-3drawer');
    const before = st().project;
    const was = before.cabinets.find((x) => x.id === a)!.width;

    st().updateCabinet(a, { width: was + 3 });
    const fx = editEffects(before, st().project, a)!;

    expect(fx.sizes).toEqual([{ label: 'Width', from: was, to: was + 3 }]);
    expect(fx.open!.wallLabel).toBe('Wall 1');
    expect(fx.open!.from - fx.open!.to).toBeCloseTo(3, 4);
    expect(fx.moved.map((m) => m.id).sort()).toEqual([b, c].sort());
    for (const m of fx.moved) expect(m.by).toBeCloseTo(3, 4);
    expect(fx.price!.to).toBeGreaterThan(fx.price!.from);
    expect(fx.total!.to).toBeGreaterThan(fx.total!.from);
    expect(fx.overBy).toBeUndefined();
  });

  it('says nothing when the size is back where it started', () => {
    const [a] = addRun('base-1door');
    const before = st().project;
    const was = before.cabinets[0].width;
    st().updateCabinet(a, { width: was + 6 });
    st().updateCabinet(a, { width: was });
    expect(editEffects(before, st().project, a)).toBeNull();
  });

  it('flags a run that now runs past the wall', () => {
    const [a] = addRun('base-1door', 'base-2door');
    const before = st().project;
    st().updateCabinet(a, { width: 160 });
    const fx = editEffects(before, st().project, a)!;
    expect(fx.overBy).toBeGreaterThan(0);
  });
});

describe('EditEffectCard', () => {
  it('shows the change and puts the old size back', () => {
    const [a] = addRun('base-1door', 'base-2door');
    const before = st().project;
    const old = before.cabinets.find((x) => x.id === a)!;
    st().updateCabinet(a, { width: old.width + 3 });

    const putBack = vi.fn();
    render(
      <EditEffectCard before={before} project={st().project} cabinetId={a} onPutBack={putBack} onDone={() => {}} />,
    );
    expect(screen.getByText(/Open on Wall 1/)).toBeTruthy();
    expect(screen.getByText('This cabinet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Put back/ }));
    expect(putBack).toHaveBeenCalledWith({ width: old.width, height: old.height, depth: old.depth });
  });
});
