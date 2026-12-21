import { describe, expect, it } from 'vitest';
import { makeCabinet, makeProject } from '../defaults';
import { cornerBlockShape, generateCabinetParts, generateProjectParts, grooveSetout, hasOwnJoinery, joineryFrom, specFor } from '../partsGenerator';
import { buildCabinetGeometry } from '../geometry';
import { computeEstimate } from '../estimate';
import { materialThickness } from '../materials';
import { migrateProject } from '../../store/useProject';
import type { Cabinet, Project } from '../types';

/**
 * Joinery decides how long the deck and top are cut, whether there is a back
 * at all, and now whether a box gets squaring blocks. A cabinet can break from
 * the job on any of it, so these tests hold the cut list, the 3D and the
 * estimate to whatever that one cabinet says — and old jobs to what they were.
 */

function setup(overrides: Partial<Cabinet> = {}): { project: Project; cab: Cabinet } {
  const project = makeProject('Joinery test');
  const cab = makeCabinet('base', project, { width: 30, ...overrides });
  project.cabinets = [cab];
  return { project, cab };
}

const part = (project: Project, cab: Cabinet, name: string) =>
  generateCabinetParts(cab, project).parts.find((p) => p.name === name);

describe('per-cabinet joinery', () => {
  it('follows the job when the cabinet sets nothing', () => {
    const { project, cab } = setup();
    expect(hasOwnJoinery(cab)).toBe(false);
    expect(specFor(cab, project.defaults)).toMatchObject(joineryFrom(project.defaults));
  });

  it('takes only the keys the cabinet set', () => {
    const { project, cab } = setup({ joinery: { backStyle: 'applied' } });
    const spec = specFor(cab, project.defaults);
    expect(spec.backStyle).toBe('applied');
    expect(spec.carcassJoinery).toBe(project.defaults.carcassJoinery);
    expect(spec.baseTopStyle).toBe(project.defaults.baseTopStyle);
  });

  it('lengthens the deck of a dadoed cabinet and leaves its neighbour alone', () => {
    const { project, cab } = setup({ joinery: { carcassJoinery: 'dado', carcassDadoDepth: 0.25 } });
    const plain = makeCabinet('base', project, { width: 30 });
    project.cabinets.push(plain);
    const housed = part(project, cab, 'Deck / Bottom')!;
    const butted = part(project, plain, 'Deck / Bottom')!;
    expect(housed.length - butted.length).toBeCloseTo(0.5, 3);
    // The setout note rides on the dadoed cabinet's sides only.
    expect(part(project, cab, 'Side')!.notes).toMatch(/Dados/);
    expect(part(project, plain, 'Side')!.notes ?? '').not.toMatch(/Dados/);
  });

  it('drops the back for a cabinet set to no back', () => {
    const { project, cab } = setup({ joinery: { backStyle: 'none' } });
    expect(part(project, cab, 'Back')).toBeUndefined();
  });

  it('swaps stretchers for a full top on one cabinet', () => {
    const { project, cab } = setup({ joinery: { baseTopStyle: 'full' } });
    expect(part(project, cab, 'Top Stretcher')).toBeUndefined();
    expect(part(project, cab, 'Top')).toBeTruthy();
  });

  it('reaches the estimate', () => {
    const { project } = setup();
    const before = computeEstimate(project).clientTotal;
    project.cabinets[0] = { ...project.cabinets[0], joinery: { baseTopStyle: 'full', cornerBlocks: true } };
    expect(computeEstimate(project).clientTotal).toBeGreaterThan(before);
  });
});

describe('corner squaring blocks', () => {
  it('are off by default', () => {
    const { project, cab } = setup();
    expect(project.defaults.cornerBlocks).toBe(false);
    expect(generateCabinetParts(cab, project).parts.some((p) => p.category === 'cornerBlock')).toBe(false);
  });

  it('cut four braces from a rip, ends at 45° and short of the corner, when on for the job', () => {
    const { project, cab } = setup();
    project.defaults.cornerBlocks = true;
    project.defaults.cornerBlockSize = 4;
    project.defaults.cornerBlockGap = 2;
    const blocks = generateCabinetParts(cab, project).parts.filter((p) => p.category === 'cornerBlock');
    expect(blocks).toHaveLength(1);
    // Long edge = (gap + rip * sqrt2) * sqrt2 = 2 * rip + gap * sqrt2.
    expect(blocks[0].length).toBeCloseTo(8 + 2 * Math.SQRT2, 1);
    expect(blocks[0]).toMatchObject({ width: 4, qty: 4, materialId: cab.boxMaterialId });
    expect(blocks[0].notes).toMatch(/screw hole/);
    expect(blocks[0].notes).toMatch(/stretchers/);
    const shape = cornerBlockShape(specFor(cab, project.defaults));
    expect(shape.reach - shape.gap).toBeCloseTo(4 * Math.SQRT2, 6);
  });

  it('can be turned on for one cabinet only', () => {
    const { project, cab } = setup({ joinery: { cornerBlocks: true } });
    const other = makeCabinet('wall', project, { width: 30 });
    project.cabinets.push(other);
    const all = generateProjectParts(project).parts.filter((p) => p.category === 'cornerBlock');
    expect(all.map((p) => p.cabinetId)).toEqual([cab.id]);
  });

  it('skip a diagonal corner, which has no rear corners to square', () => {
    const { project, cab } = setup({ corner: 'diagonal', width: 36, depth: 24, joinery: { cornerBlocks: true } });
    expect(generateCabinetParts(cab, project).parts.some((p) => p.category === 'cornerBlock')).toBe(false);
  });

  it('are drawn as four upright braces under the stretchers, leaving the corner open', () => {
    const { project, cab } = setup({ joinery: { cornerBlocks: true } });
    const spec = specFor(cab, project.defaults);
    const t = materialThickness(project.materials, cab.boxMaterialId);
    const blocks = buildCabinetGeometry(cab, project).filter((b) => b.role === 'block');
    expect(blocks).toHaveLength(4);
    for (const b of blocks) {
      expect(b.face).toHaveLength(4);
      // Its top edge sits on the underside of the stretcher: the flat front
      // one, or the bottom edge of the rear one standing on edge...
      const top = Math.max(...b.face!.map((p) => p[1]));
      const expected = /front/.test(b.label ?? '') ? cab.height - t : cab.height - spec.stretcherWidth;
      expect(top).toBeCloseTo(expected, 6);
      // ...and no point of it touches the inside corner itself.
      const xs = b.face!.map((p) => p[0]);
      const sideX = xs.find((x, i) => xs.indexOf(x) !== i)!;
      expect(b.face!.some((p) => p[0] === sideX && Math.abs(p[1] - top) < 1e-9)).toBe(false);
    }
    expect(spec.cornerBlockGap).toBe(2);
  });
});

describe('base stretchers', () => {
  it('lay the front one flat and stand the rear one on edge against the back', () => {
    const { project, cab } = setup();
    const spec = specFor(cab, project.defaults);
    const t = materialThickness(project.materials, cab.boxMaterialId);
    const boxes = buildCabinetGeometry(cab, project);
    const front = boxes.find((b) => b.label === 'Front stretcher')!;
    const rear = boxes.find((b) => b.label === 'Rear stretcher')!;
    expect(front.size[1]).toBeCloseTo(t, 6);
    expect(front.size[2]).toBeCloseTo(spec.stretcherWidth, 6);
    expect(rear.size[1]).toBeCloseTo(spec.stretcherWidth, 6);
    expect(rear.size[2]).toBeCloseTo(t, 6);
    // Its top is flush with the top of the box.
    expect(rear.pos[1] + rear.size[1] / 2).toBeCloseTo(cab.height, 6);
  });
});

describe('grooves in the 3D view', () => {
  it('draws a groove each side for every dado in the setout', () => {
    const { project, cab } = setup({
      shelfCount: 1,
      adjustableShelves: false,
      joinery: { carcassJoinery: 'dado', backStyle: 'applied', baseTopStyle: 'full' },
    });
    const spec = specFor(cab, project.defaults);
    const setout = grooveSetout(cab, spec, project.materials);
    expect(setout.map((g) => g.label)).toEqual(['Deck', 'Shelf 1', 'Top']);
    const grooves = buildCabinetGeometry(cab, project).filter((b) => b.role === 'groove');
    expect(grooves).toHaveLength(setout.length * 2);
    // Each sits at the setout height and is as deep as the dado.
    const t = materialThickness(project.materials, cab.boxMaterialId);
    const deck = grooves.filter((g) => g.label === 'Deck dado');
    for (const g of deck) {
      expect(g.size[0]).toBeCloseTo(spec.carcassDadoDepth, 3);
      expect(g.size[1]).toBeCloseTo(t, 3);
      expect(g.pos[1]).toBeCloseTo(spec.toeKickHeight + t / 2, 3);
    }
  });

  it('draws the back rabbet and nothing else on a butt-jointed box', () => {
    const { project, cab } = setup();
    const grooves = buildCabinetGeometry(cab, project).filter((b) => b.role === 'groove');
    expect(grooves.map((g) => g.label)).toEqual(['Back rabbet', 'Back rabbet']);
  });

  it('draws no grooves for a butt box with an applied back', () => {
    const { project, cab } = setup({ joinery: { backStyle: 'applied' } });
    expect(buildCabinetGeometry(cab, project).some((b) => b.role === 'groove')).toBe(false);
  });
});

describe('older saved jobs', () => {
  it('open with blocks off and every cabinet on the job joinery, cutting the same parts', () => {
    const { project } = setup();
    const before = generateProjectParts(project).parts.map((p) => [p.name, p.length, p.width, p.qty]);
    const old = JSON.parse(JSON.stringify(project));
    delete old.defaults.cornerBlocks;
    delete old.defaults.cornerBlockSize;
    delete old.defaults.cornerBlockGap;
    const migrated = migrateProject(old);
    expect(migrated.defaults.cornerBlocks).toBe(false);
    expect(migrated.cabinets[0].joinery).toBeUndefined();
    const after = generateProjectParts(migrated).parts.map((p) => [p.name, p.length, p.width, p.qty]);
    expect(after).toEqual(before);
  });

  it('move a block size saved under the old meaning to the new 4" rip', () => {
    const { project } = setup({ joinery: { cornerBlocks: true, cornerBlockSize: 3 } });
    const old = JSON.parse(JSON.stringify(project));
    old.defaults.cornerBlockSize = 3;
    delete old.defaults.cornerBlockGap;
    const migrated = migrateProject(old);
    expect(migrated.defaults.cornerBlockSize).toBe(4);
    expect(migrated.defaults.cornerBlockGap).toBe(2);
    expect(migrated.cabinets[0].joinery?.cornerBlockSize).toBe(4);
    // A size someone actually typed survives.
    const typed = JSON.parse(JSON.stringify(project));
    typed.defaults.cornerBlockSize = 5;
    delete typed.defaults.cornerBlockGap;
    expect(migrateProject(typed).defaults.cornerBlockSize).toBe(5);
  });

  it('still cut parts if a spec somehow lacks the block settings', () => {
    const { project, cab } = setup();
    const spec = { ...project.defaults } as Partial<Project['defaults']>;
    delete spec.cornerBlocks;
    delete spec.cornerBlockSize;
    expect(specFor(cab, spec as Project['defaults']).cornerBlocks).toBe(false);
  });
});
