import { describe, expect, it } from 'vitest';
import type { Cabinet, Project } from '../types';
import { CABINET_PRESETS, makeCabinet, makeProject } from '../defaults';
import { buildCabinetGeometry, DRAWER_OPEN_FRACTION, drawerGroups } from '../geometry';
import { generateCabinetParts, specFor } from '../partsGenerator';
import { materialThickness } from '../materials';
import { designFromCabinet } from '../designFromCabinet';
import { makePart } from '../customDesign';

function preset(key: string, construction: 'faceFrame' | 'frameless' = 'faceFrame'): { project: Project; cab: Cabinet } {
  const project = makeProject();
  project.defaults.construction = construction;
  const cab = CABINET_PRESETS.find((p) => p.key === key)!.build(makeCabinet('base', project), project.defaults);
  project.cabinets = [cab];
  return { project, cab };
}

/** The cut list rounds to the nearest 1/32". */
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1 / 64 + 1e-9);

const ext = (b: { pos: number[]; size: number[] }, axis: 0 | 1 | 2) => [
  b.pos[axis] - b.size[axis] / 2,
  b.pos[axis] + b.size[axis] / 2,
];

describe('drawer boxes in 3D', () => {
  for (const construction of ['faceFrame', 'frameless'] as const) {
    it(`draw each ${construction} box at the size the cut list cuts it`, () => {
      const { project, cab } = preset('base-3drawer', construction);
      const boxes = buildCabinetGeometry(cab, project);
      const cut = generateCabinetParts(cab, project).parts;
      const dbt = materialThickness(project.materials, cab.drawerBoxMaterialId);

      cab.drawers.forEach((_, i) => {
        const n = i + 1;
        const mine = boxes.filter((b) => b.role === 'drawerBox' && b.drawer === i);
        expect(mine.map((b) => b.label)).toEqual([
          `Drawer ${n} box side`,
          `Drawer ${n} box side`,
          `Drawer ${n} box front`,
          `Drawer ${n} box back`,
          `Drawer ${n} bottom`,
        ]);
        const side = cut.find((p) => p.name === `Drawer ${n} Box Side`)!;
        const fb = cut.find((p) => p.name === `Drawer ${n} Box Front/Back`)!;
        const bottom = cut.find((p) => p.name === `Drawer ${n} Bottom`)!;
        const [s] = mine;
        // Side: depth long, box height wide, stock thick.
        near(s.size[2], side.length);
        near(s.size[1], side.width);
        near(s.size[0], dbt);
        const front = mine[2];
        near(front.size[0], fb.length);
        near(front.size[1], fb.width);
        const bot = mine[4];
        const [bw, bd] = [bot.size[0], bot.size[2]].sort((a, b) => a - b);
        const [cw, cd] = [bottom.length, bottom.width].sort((a, b) => a - b);
        near(bw, cw);
        near(bd, cd);
      });
    });

    it(`keep the ${construction} boxes inside the carcass and behind their fronts`, () => {
      const { project, cab } = preset('base-4drawer', construction);
      const spec = specFor(cab, project.defaults);
      const t = materialThickness(project.materials, cab.boxMaterialId);
      const boxes = buildCabinetGeometry(cab, project);
      const sides = boxes.filter((b) => b.label === 'Side');
      const inner0 = Math.min(...sides.map((b) => ext(b, 0)[1]));
      const inner1 = Math.max(...sides.map((b) => ext(b, 0)[0]));
      const deck = boxes.find((b) => b.label === 'Deck')!;
      const deckTop = ext(deck, 1)[1];
      const back = boxes.find((b) => b.role === 'back')!;
      const backFace = ext(back, 2)[1];

      for (const b of boxes.filter((x) => x.role === 'drawerBox')) {
        const [x0, x1] = ext(b, 0);
        const [y0, y1] = ext(b, 1);
        const [z0] = ext(b, 2);
        // The bottom runs into its grooves, so only the box walls are held to the sides.
        if (!/bottom/.test(b.label ?? '')) {
          expect(x0).toBeGreaterThanOrEqual(inner0 + spec.drawerSlideClearance - 1e-6);
          expect(x1).toBeLessThanOrEqual(inner1 - spec.drawerSlideClearance + 1e-6);
          expect(z0).toBeGreaterThanOrEqual(backFace - 1e-6);
        }
        expect(y0).toBeGreaterThanOrEqual(deckTop - 1e-6);
        expect(y1).toBeLessThanOrEqual(cab.height - t + 1e-6);
      }

      // Each box sits level with its own front.
      for (const g of drawerGroups(boxes).drawers) {
        const front = g.boxes.find((b) => b.role === 'drawerFront')!;
        const side = g.boxes.find((b) => b.label?.endsWith('box side'))!;
        const [fy0, fy1] = ext(front, 1);
        const mid = side.pos[1];
        expect(mid).toBeGreaterThan(fy0);
        expect(mid).toBeLessThan(fy1);
        // And behind it.
        expect(ext(side, 2)[1]).toBeLessThanOrEqual(ext(front, 2)[0] + 1e-6);
      }
    });
  }

  it('slide each drawer out as one piece by most of its depth', () => {
    const { project, cab } = preset('base-door-drawer');
    const boxes = buildCabinetGeometry(cab, project);
    const { fixed, drawers } = drawerGroups(boxes);
    expect(drawers).toHaveLength(1);
    const [d] = drawers;
    expect(d.boxes.filter((b) => b.role === 'drawerFront')).toHaveLength(1);
    expect(d.boxes.filter((b) => b.role === 'drawerBox')).toHaveLength(5);
    const side = d.boxes.find((b) => b.label?.endsWith('box side'))!;
    expect(d.travel).toBeCloseTo(side.size[2] * DRAWER_OPEN_FRACTION, 6);
    // Doors and the carcass stay put.
    expect(fixed.some((b) => b.role === 'door')).toBe(true);
    expect(fixed.some((b) => b.role === 'drawerFront' || b.role === 'drawerBox')).toBe(false);
  });

  it('still draw the boxes with the doors hidden, so you can look in', () => {
    const { project, cab } = preset('base-3drawer');
    const boxes = buildCabinetGeometry(cab, project, { showDoors: false });
    expect(boxes.some((b) => b.role === 'drawerFront')).toBe(false);
    expect(boxes.filter((b) => b.role === 'drawerBox')).toHaveLength(15);
  });

  it('give a false front no box and leave it fixed', () => {
    const { project, cab } = preset('base-sink');
    const boxes = buildCabinetGeometry(cab, project);
    expect(boxes.some((b) => b.role === 'drawerBox')).toBe(false);
    const ff = boxes.find((b) => b.label === 'False front');
    expect(ff).toBeDefined();
    expect(ff!.drawer).toBeUndefined();
  });
});

describe('drawer boxes on a designed cabinet', () => {
  it('draw a box behind a front that has one, and none behind one that does not', () => {
    const project = makeProject();
    const base = makeCabinet('base', project, { width: 24, height: 34.5, depth: 24 });
    const withBox = makePart('drawerFront', { x: 0, y: 28, z: 23.25, w: 24, h: 6, d: 0.75 });
    const fixedFront = makePart('drawerFront', { x: 0, y: 20, z: 23.25, w: 24, h: 6, d: 0.75, drawerBox: false });
    const cab: Cabinet = { ...base, design: { parts: [withBox, fixedFront] } };
    project.cabinets = [cab];
    const boxes = buildCabinetGeometry(cab, project);
    const drawn = boxes.filter((b) => b.role === 'drawerBox');
    expect(drawn).toHaveLength(5);
    expect(drawn.every((b) => b.partId === withBox.id)).toBe(true);
    const cut = generateCabinetParts(cab, project).parts;
    const side = cut.find((p) => p.category === 'drawerBoxSide')!;
    const s = drawn.find((b) => b.label?.endsWith('box side'))!;
    expect(s.size[2]).toBeCloseTo(side.length, 6);
    expect(s.size[1]).toBeCloseTo(side.width, 6);
    // It stands right behind its front.
    expect(ext(s, 2)[1]).toBeCloseTo(withBox.z, 6);
    const { drawers } = drawerGroups(boxes);
    expect(drawers).toHaveLength(1);
    expect(boxes.find((b) => b.partId === fixedFront.id)!.drawer).toBeUndefined();
  });

  it('carry the recipe box over when a cabinet is broken into parts', () => {
    const { project, cab } = preset('base-3drawer');
    const { parts, skipped } = designFromCabinet(cab, project);
    expect(skipped).toEqual([]);
    expect(parts.some((p) => /box|bottom$/i.test(p.name) && p.kind !== 'bottom')).toBe(false);
    const fronts = parts.filter((p) => p.kind === 'drawerFront');
    expect(fronts).toHaveLength(3);
    const recipe = generateCabinetParts(cab, project).parts.filter((p) => p.category === 'drawerBoxSide');
    const designedCut = generateCabinetParts({ ...cab, design: { parts } }, project).parts.filter(
      (p) => p.category === 'drawerBoxSide',
    );
    expect(designedCut.map((p) => [p.length, p.width])).toEqual(recipe.map((p) => [p.length, p.width]));
  });

  it('leave a false front without a box when broken into parts', () => {
    const { project, cab } = preset('base-sink');
    const { parts } = designFromCabinet(cab, project);
    const ff = parts.find((p) => p.kind === 'drawerFront')!;
    expect(ff.drawerBox).toBe(false);
  });
});
