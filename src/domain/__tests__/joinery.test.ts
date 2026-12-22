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

  it('cut two braces from a rip, ends at 45° and short of the corner, when on for the job', () => {
    const { project, cab } = setup();
    project.defaults.cornerBlocks = true;
    project.defaults.cornerBlockSize = 4;
    project.defaults.cornerBlockGap = 2;
    const blocks = generateCabinetParts(cab, project).parts.filter((p) => p.category === 'cornerBlock');
    expect(blocks).toHaveLength(1);
    // Long edge = (gap + rip * sqrt2) * sqrt2 = 2 * rip + gap * sqrt2.
    expect(blocks[0].length).toBeCloseTo(8 + 2 * Math.SQRT2, 1);
    expect(blocks[0]).toMatchObject({ width: 4, qty: 2, materialId: cab.boxMaterialId });
    expect(blocks[0].notes).toMatch(/screw hole/);
    expect(blocks[0].notes).toMatch(/rear stretcher/);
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

  it('are drawn as two braces laid flat against the rear stretcher, leaving the corner open', () => {
    const { project, cab } = setup({ joinery: { cornerBlocks: true } });
    const spec = specFor(cab, project.defaults);
    const t = materialThickness(project.materials, cab.boxMaterialId);
    const boxes = buildCabinetGeometry(cab, project);
    const blocks = boxes.filter((b) => b.role === 'block');
    expect(blocks).toHaveLength(2);
    expect(blocks.every((b) => /rear/.test(b.label ?? ''))).toBe(true);
    const rear = boxes.find((b) => b.label === 'Rear stretcher')!;
    const rearFace = rear.pos[2] + rear.size[2] / 2;
    for (const b of blocks) {
      // A plan outline extruded the stock thickness, flush with the top.
      expect(b.polygon).toHaveLength(4);
      expect(b.size[1]).toBeCloseTo(t, 6);
      expect(b.pos[1] + t / 2).toBeCloseTo(cab.height, 6);
      // Tight to the front face of the rear stretcher standing on the back.
      const zs = b.polygon!.map((p) => p[1]);
      expect(Math.min(...zs)).toBeCloseTo(rearFace, 6);
      // No point of it touches the inside corner itself.
      const xs = b.polygon!.map((p) => p[0]);
      const sideX = xs.find((x, i) => xs.indexOf(x) !== i)!;
      const cornerZ = zs.find((z, i) => zs.indexOf(z) !== i)!;
      expect(b.polygon!.some((p) => p[0] === sideX && p[1] === cornerZ)).toBe(false);
    }
    expect(spec.cornerBlockGap).toBe(2);
  });

  it('leave wall cabinets out, in the cut list and in 3D', () => {
    const { project } = setup();
    project.defaults.cornerBlocks = true;
    const wall = makeCabinet('wall', project, { width: 30 });
    project.cabinets = [wall];
    expect(generateCabinetParts(wall, project).parts.some((p) => p.category === 'cornerBlock')).toBe(false);
    expect(buildCabinetGeometry(wall, project).some((b) => b.role === 'block')).toBe(false);
  });

  it('leave sink bases out, even when the cabinet turns them on', () => {
    const { project, cab } = setup({
      width: 36,
      joinery: { cornerBlocks: true },
      sink: { style: 'undermount', width: 30, frontToBack: 18, bowlDepth: 9, apronHeight: 10, faucet: true },
    });
    project.defaults.cornerBlocks = true;
    expect(generateCabinetParts(cab, project).parts.some((p) => p.category === 'cornerBlock')).toBe(false);
    expect(buildCabinetGeometry(cab, project).some((b) => b.role === 'block')).toBe(false);
    // A plain base beside it still gets them.
    const plain = makeCabinet('base', project, { width: 30 });
    expect(generateCabinetParts(plain, project).parts.some((p) => p.category === 'cornerBlock')).toBe(true);
  });
});

describe('blind corner base', () => {
  const blind = (construction: 'faceFrame' | 'frameless', blindSide: 'left' | 'right' = 'left') => {
    const { project, cab } = setup({ corner: 'blind', width: 36, blindWidth: 24, blindSide, doorCount: 1, drawers: [] });
    project.defaults.construction = construction;
    return { project, cab, boxes: buildCabinetGeometry(cab, project) };
  };

  it('puts a face frame door on the reachable side and closes the blind side', () => {
    const { project, cab, boxes } = blind('faceFrame');
    const stile = project.defaults.frameStileWidth;
    const doors = boxes.filter((b) => b.role === 'door');
    expect(doors).toHaveLength(1);
    const door = doors[0];
    // Reachable face is 12": the door is centred on it, not on the cabinet.
    expect(door.pos[0]).toBeCloseTo(24 + 6, 3);
    expect(door.pos[0] - door.size[0] / 2).toBeGreaterThan(24);
    const mullion = boxes.find((b) => b.label === 'Blind mullion')!;
    expect(mullion.pos[0]).toBeCloseTo(24 + stile / 2, 6);
    const panel = boxes.find((b) => b.label === 'Blind panel')!;
    expect(panel.pos[0] - panel.size[0] / 2).toBeCloseTo(stile, 6);
    expect(panel.pos[0] + panel.size[0] / 2).toBeCloseTo(24, 6);

    const parts = generateCabinetParts(cab, project).parts;
    expect(parts.find((p) => p.name === 'Blind Mullion')).toMatchObject({ qty: 1, width: stile });
    expect(parts.find((p) => p.name === 'Blind Panel')!.width).toBeCloseTo(24 - stile, 6);
    // Top and bottom rails run the full width between the end stiles.
    const rails = parts.filter((p) => p.category === 'faceFrameRail');
    expect(rails.every((r) => Math.abs(r.length - (36 - 2 * stile)) < 1e-6)).toBe(true);
  });

  it('mirrors when the blind side is on the right', () => {
    const { boxes } = blind('faceFrame', 'right');
    const door = boxes.find((b) => b.role === 'door')!;
    expect(door.pos[0]).toBeCloseTo(6, 3);
    const panel = boxes.find((b) => b.label === 'Blind panel')!;
    expect(panel.pos[0] - panel.size[0] / 2).toBeCloseTo(12, 6);
  });

  it('covers the blind side of a frameless one with a fixed panel', () => {
    const { project, cab, boxes } = blind('frameless');
    const door = boxes.find((b) => b.role === 'door')!;
    expect(door.pos[0] - door.size[0] / 2).toBeGreaterThan(24);
    const panel = boxes.find((b) => b.label === 'Blind panel')!;
    expect(panel.pos[0] + panel.size[0] / 2).toBeLessThan(24);
    const cut = generateCabinetParts(cab, project).parts.find((p) => p.name === 'Blind Panel')!;
    expect(cut.width).toBeCloseTo(panel.size[0], 6);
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
