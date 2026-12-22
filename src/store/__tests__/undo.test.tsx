// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HISTORY_LIMIT, useProject } from '../useProject';
import { handleUndoKey, UndoRedo } from '../../components/UndoRedo';

/**
 * Undo is the safety net under every edit: a change made by mistake, even a
 * big one like applying shop standards, has to come straight back.
 */

const st = () => useProject.getState();
const firstWall = () => st().project.room.walls[0].id;

function freshJob() {
  st().newProject('Undo test');
  st().setActiveWall(firstWall());
}

function key(init: KeyboardEventInit, target: EventTarget = document.body) {
  const e = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

beforeEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  freshJob();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('undo and redo', () => {
  it('starts a job with nothing to undo', () => {
    expect(st().canUndo).toBe(false);
    expect(st().canRedo).toBe(false);
  });

  it('takes back an added cabinet and puts it back again', () => {
    st().addCabinet('base-1door');
    const added = st().project.cabinets.length;
    expect(added).toBeGreaterThan(0);
    expect(st().canUndo).toBe(true);

    st().undo();
    expect(st().project.cabinets.length).toBe(added - 1);
    expect(st().canRedo).toBe(true);

    st().redo();
    expect(st().project.cabinets.length).toBe(added);
    expect(st().canRedo).toBe(false);
  });

  it('steps back one change at a time and saves the undone job to the browser', () => {
    st().addCabinet('base-1door');
    const id = st().project.cabinets.at(-1)!.id;
    const w0 = st().project.cabinets.at(-1)!.width;
    st().updateCabinet(id, { width: 30 });
    st().removeCabinet(id);
    expect(st().project.cabinets.find((c) => c.id === id)).toBeUndefined();

    st().undo();
    expect(st().project.cabinets.find((c) => c.id === id)?.width).toBe(30);
    st().undo();
    expect(st().project.cabinets.find((c) => c.id === id)?.width).toBe(w0);

    const saved = JSON.parse(localStorage.getItem('cabinetry.project.v1')!);
    expect(saved.cabinets.find((c: { id: string }) => c.id === id).width).toBe(w0);
  });

  it('undoes settings changes', () => {
    const before = st().project.defaults.stretcherWidth;
    st().updateDefaults({ stretcherWidth: before + 1 });
    st().undo();
    expect(st().project.defaults.stretcherWidth).toBe(before);
  });

  it('a new change after undo drops the redo steps', () => {
    st().addCabinet('base-1door');
    st().undo();
    expect(st().canRedo).toBe(true);
    st().addCabinet('base-2door');
    expect(st().canRedo).toBe(false);
  });

  it('stamps an undone job as the newest edit so sync keeps it', () => {
    st().addCabinet('base-1door');
    const stampBefore = st().project.updatedAt;
    st().undo();
    expect(Date.parse(st().project.updatedAt)).toBeGreaterThanOrEqual(Date.parse(stampBefore));
  });

  it('typing in one box is a single undo step', () => {
    st().addCabinet('base-1door');
    const id = st().project.cabinets.at(-1)!.id;
    const w0 = st().project.cabinets.at(-1)!.width;
    const input = document.createElement('input');
    input.type = 'number';
    document.body.appendChild(input);
    input.focus();
    st().updateCabinet(id, { width: 3 });
    st().updateCabinet(id, { width: 36 });
    st().updateCabinet(id, { width: 36.5 });
    input.blur();
    input.remove();

    st().undo();
    expect(st().project.cabinets.find((c) => c.id === id)?.width).toBe(w0);
  });

  it('typing that pauses becomes separate steps', () => {
    vi.useFakeTimers();
    st().addCabinet('base-1door');
    const id = st().project.cabinets.at(-1)!.id;
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    st().updateCabinet(id, { width: 30 });
    vi.advanceTimersByTime(1500);
    st().updateCabinet(id, { width: 33 });
    input.remove();

    st().undo();
    expect(st().project.cabinets.find((c) => c.id === id)?.width).toBe(30);
  });

  it('one drag in the plan is one undo step', () => {
    st().addCabinet('base-1door');
    const cab = st().project.cabinets.at(-1)!;
    const startAlong = cab.along;
    st().moveItem('cabinet', cab.id, 10, 0);
    st().moveItem('cabinet', cab.id, 20, 0);
    st().moveItem('cabinet', cab.id, 30, 0);
    st().undo();
    expect(st().project.cabinets.find((c) => c.id === cab.id)?.along).toBe(startAlong);
  });

  it('separate clicks are separate steps', () => {
    st().addCabinet('base-1door');
    st().addCabinet('base-2door');
    const n = st().project.cabinets.length;
    st().undo();
    expect(st().project.cabinets.length).toBe(n - 1);
  });

  it('keeps a limited history', () => {
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) st().updateLabor({ shopRatePerHour: i });
    let steps = 0;
    while (st().canUndo) {
      st().undo();
      steps++;
    }
    expect(steps).toBe(HISTORY_LIMIT);
  });

  it('switching jobs starts a clean history', () => {
    st().addCabinet('base-1door');
    expect(st().canUndo).toBe(true);
    st().newProject('Another job');
    expect(st().canUndo).toBe(false);
    expect(st().canRedo).toBe(false);
  });
});

describe('keyboard shortcuts', () => {
  it('Ctrl+Z undoes and Ctrl+Y / Ctrl+Shift+Z redo', () => {
    st().addCabinet('base-1door');
    const n = st().project.cabinets.length;
    expect(handleUndoKey(key({ key: 'z', ctrlKey: true }))).toBe(true);
    expect(st().project.cabinets.length).toBe(n - 1);
    expect(handleUndoKey(key({ key: 'y', ctrlKey: true }))).toBe(true);
    expect(st().project.cabinets.length).toBe(n);
    handleUndoKey(key({ key: 'z', metaKey: true }));
    expect(handleUndoKey(key({ key: 'Z', metaKey: true, shiftKey: true }))).toBe(true);
    expect(st().project.cabinets.length).toBe(n);
  });

  it('leaves Ctrl+Z to the text box while typing', () => {
    st().addCabinet('base-1door');
    const n = st().project.cabinets.length;
    const input = document.createElement('input');
    expect(handleUndoKey(key({ key: 'z', ctrlKey: true }, input))).toBe(false);
    expect(st().project.cabinets.length).toBe(n);
  });
});

describe('top bar buttons', () => {
  it('are disabled until there is something to undo, then work', () => {
    render(<UndoRedo />);
    const undo = screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    const redo = screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement;
    expect(undo.disabled).toBe(true);
    expect(redo.disabled).toBe(true);

    act(() => st().addCabinet('base-1door'));
    const n = st().project.cabinets.length;
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(st().project.cabinets.length).toBe(n - 1);
    expect((screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(st().project.cabinets.length).toBe(n);
  });
});

describe('matching designed parts to their stock thickness', () => {
  /** A face frame cabinet broken into parts, with its frame drawn at the board's 13/16". */
  function thickFrames() {
    st().updateDefaults({ construction: 'faceFrame' });
    st().addCabinet('base-1door');
    const id = st().project.cabinets[0].id;
    st().updateCabinet(id, { faceMaterialId: 'lbr-poplar-44' });
    st().convertToDesign(id);
    st().updateDesign(
      id,
      (ps) =>
        ps.map((p) =>
          p.kind === 'faceFrameStile' || p.kind === 'faceFrameRail' ? { ...p, z: p.z + p.d - 13 / 16, d: 13 / 16 } : p,
        ),
      null,
    );
    return id;
  }
  const frames = () =>
    st().project.cabinets[0].design!.parts.filter((p) => p.kind === 'faceFrameStile' || p.kind === 'faceFrameRail');

  it('breaking into parts draws the frame at the face frame thickness', () => {
    st().updateDefaults({ construction: 'faceFrame' });
    st().addCabinet('base-1door');
    const id = st().project.cabinets[0].id;
    st().updateCabinet(id, { faceMaterialId: 'lbr-poplar-44' });
    st().convertToDesign(id);
    expect(frames().length).toBeGreaterThan(0);
    for (const p of frames()) expect(p.d).toBeCloseTo(0.75);
  });

  it('fixes every flagged part in one step that undo takes back', () => {
    const id = thickFrames();
    const n = frames().length;
    expect(frames().every((p) => Math.abs(p.d - 13 / 16) < 1e-9)).toBe(true);
    expect(st().matchStockThickness(id)).toBe(n);
    expect(frames().every((p) => Math.abs(p.d - 0.75) < 1e-9)).toBe(true);
    expect(st().matchStockThickness()).toBe(0);
    st().undo();
    expect(frames().every((p) => Math.abs(p.d - 13 / 16) < 1e-9)).toBe(true);
  });
});
