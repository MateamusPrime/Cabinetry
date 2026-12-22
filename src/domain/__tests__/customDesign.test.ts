import { describe, expect, it } from 'vitest';
import type { Cabinet, CustomPart, Project } from '../types';
import { CABINET_PRESETS, makeCabinet, makeProject } from '../defaults';
import {
  cabinetCounts,
  designBounds,
  duplicatePart,
  fitCabinetToDesign,
  magnetize,
  magnetizeFace,
  makePart,
  matchStockThickness,
  mirrorPart,
  movePart,
  overlappingParts,
  partAxes,
  partForCabinet,
  partNotches,
  partStockThickness,
  resizePart,
  starterDesign,
  stretchDesign,
  syncDesignToSize,
  normalizeDesign,
  customPartInputs,
  thicknessMismatch,
  withThickness,
} from '../customDesign';
import { designFromCabinet } from '../designFromCabinet';
import { cornerBlockShape, generateCabinetParts, generateProjectParts, specFor } from '../partsGenerator';
import { buildCabinetGeometry } from '../geometry';
import { computeEstimate } from '../estimate';
import { buildTakeoff } from '../nesting';
import { sheetToDxf } from '../dxf';
import { materialThickness } from '../materials';
import {
  cabinetFromLibrary,
  isLibraryKey,
  libraryIdOf,
  libraryKey,
  makeLibraryCabinet,
  normalizeLibraryCabinet,
  templateFrom,
} from '../cabinetLibrary';

function designed(project: Project, parts?: CustomPart[]): Cabinet {
  const base = makeCabinet('base', project, { width: 24, height: 34.5, depth: 24 });
  const t = materialThickness(project.materials, base.boxMaterialId);
  const bt = materialThickness(project.materials, base.backMaterialId);
  return fitCabinetToDesign({ ...base, design: parts ? { parts } : starterDesign('base', base, t, bt) });
}

describe('designed cabinets on the cut list', () => {
  it('cuts each drawn part at its drawn size, thinnest side as the stock', () => {
    const project = makeProject();
    const cab = designed(project);
    const { parts, warnings } = generateCabinetParts(cab, project);
    expect(warnings).toEqual([]);
    const side = parts.find((p) => p.name === 'Left side')!;
    expect(side).toMatchObject({ category: 'side', length: 34.5, width: 24, qty: 1, materialId: cab.boxMaterialId });
    const bottom = parts.find((p) => p.name === 'Bottom')!;
    const t = cab.design!.parts.find((p) => p.name === 'Left side')!.w;
    expect(bottom.length).toBe(24 - 2 * t);
    expect(bottom.category).toBe('bottom');
    const back = parts.find((p) => p.name === 'Back')!;
    expect(back.materialId).toBe(cab.backMaterialId);
  });

  it('takes the grain direction as the length, and the longer side when there is none', () => {
    const shelf = makePart('shelf', { w: 22.5, h: 0.75, d: 11, grain: 'x' });
    expect(partAxes(shelf)).toEqual({ thick: 'y', length: 'x', width: 'z' });
    const across = { ...shelf, grain: 'z' as const };
    expect(partAxes(across).length).toBe('z');
    const loose = { ...shelf, grain: 'none' as const };
    expect(partAxes(loose).length).toBe('x');
  });

  it('warns when a part is drawn thicker than its stock', () => {
    const project = makeProject();
    const cab = designed(project, [makePart('side', { name: 'Chunky', w: 1.5, h: 30, d: 24 })]);
    const { warnings } = generateCabinetParts(cab, project);
    expect(warnings.join(' ')).toMatch(/Chunky.*1 1\/2" thick/);
  });

  it('builds a drawer box with slides behind a drawer front, and none behind a false front', () => {
    const project = makeProject();
    const t = 0.75;
    const parts = [
      ...starterDesign('base', { width: 24, height: 34.5, depth: 24 }, 0.75, 0.5).parts,
      makePart('drawerFront', { name: 'Top drawer', x: 0, y: 28, z: 24, w: 24, h: 6, d: t, drawerBox: true }),
      makePart('drawerFront', { name: 'Tip-out', x: 0, y: 22, z: 24, w: 24, h: 6, d: t, drawerBox: false }),
      makePart('door', { name: 'Door', x: 0, y: 4, z: 24, w: 24, h: 18, d: t }),
    ];
    const cab = designed(project, parts);
    const cut = generateCabinetParts(cab, project).parts;
    expect(cut.filter((p) => p.category === 'drawerBoxSide')).toHaveLength(1);
    expect(cut.find((p) => p.category === 'drawerBoxSide')!.qty).toBe(2);
    expect(cut.filter((p) => p.category === 'drawerBottom')).toHaveLength(1);
    expect(cabinetCounts(cab)).toMatchObject({ doors: 1, drawers: 1, falseFronts: 1 });

    const est = computeEstimate({ ...project, cabinets: [cab] });
    const hw = (id: string) => est.hardwareCounts.find((h) => h.item.id === id)?.qty ?? 0;
    expect(hw('hw-slide-undermount')).toBe(1);
    expect(hw('hw-hinge-softclose')).toBeGreaterThanOrEqual(2);
  });

  it('nests, prices and exports its parts like any cabinet', () => {
    const project = makeProject();
    const cab = designed(project);
    const job = { ...project, cabinets: [cab] };
    const { parts } = generateProjectParts(job);
    expect(parts.length).toBe(cab.design!.parts.length);
    const takeoff = buildTakeoff(parts, job.materials, job.defaults.kerf, job.defaults.sheetTrim, 0.15, () => undefined);
    expect(takeoff.sheetResults.reduce((a, r) => a + r.sheets.length, 0)).toBeGreaterThan(0);
    expect(computeEstimate(job).clientTotal).toBeGreaterThan(0);
    const sheet = takeoff.sheetResults[0];
    expect(sheetToDxf(sheet.sheets[0])).toContain('Left side');
  });

  it('draws one box per part, each where it was placed', () => {
    const project = makeProject();
    const cab = designed(project);
    const boxes = buildCabinetGeometry(cab, project);
    expect(boxes).toHaveLength(cab.design!.parts.length);
    const side = cab.design!.parts.find((p) => p.name === 'Right side')!;
    const box = boxes.find((b) => b.partId === side.id)!;
    expect(box.pos[0]).toBeCloseTo(side.x + side.w / 2);
    expect(box.size).toEqual([side.w, side.h, side.d]);
  });

  it('every from-scratch preset builds cleanly', () => {
    const project = makeProject();
    for (const preset of CABINET_PRESETS.filter((p) => p.key.startsWith('custom-'))) {
      const cab = preset.build(makeCabinet(preset.type, project), project.defaults);
      expect(cab.design!.parts.length).toBeGreaterThan(4);
      expect(generateCabinetParts(cab, project).warnings).toEqual([]);
      const b = designBounds(cab.design!.parts)!;
      expect([b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0]).toEqual([cab.width, cab.height, cab.depth]);
    }
  });
});

describe('editing a design', () => {
  it('fits the cabinet to its parts and puts the corner at zero', () => {
    const project = makeProject();
    const cab = designed(project);
    const moved = cab.design!.parts.map((p) => (p.name === 'Left side' ? { ...p, x: -6 } : p));
    const fitted = fitCabinetToDesign({ ...cab, design: { parts: moved } });
    expect(fitted.width).toBe(30);
    expect(Math.min(...fitted.design!.parts.map((p) => p.x))).toBe(0);
  });

  it('stretches what spans the cabinet and keeps the sides their thickness', () => {
    const project = makeProject();
    const cab = designed(project);
    const parts = stretchDesign(cab.design!.parts, 'x', 24, 36);
    const t = cab.design!.parts.find((p) => p.name === 'Right side')!.w;
    const right = parts.find((p) => p.name === 'Right side')!;
    expect(right.w).toBe(t);
    expect(right.x).toBe(36 - t);
    expect(parts.find((p) => p.name === 'Bottom')!.w).toBeCloseTo(36 - 2 * t);
    expect(parts.find((p) => p.name === 'Left side')!.x).toBe(0);
  });

  it('carries a new size onto the parts, whoever changed it', () => {
    const project = makeProject();
    const cab = designed(project);
    const next = syncDesignToSize({ ...cab, width: 30, height: 30 });
    const b = designBounds(next.design!.parts)!;
    expect(b.x1).toBeCloseTo(30);
    expect(b.y1).toBeCloseTo(30);
    expect(next.width).toBeCloseTo(30);
    // Already the right size: the same object comes back.
    expect(syncDesignToSize(cab)).toBe(cab);
  });

  it('moves and resizes on the snap', () => {
    const p = makePart('shelf', { x: 1, y: 10, z: 0, w: 20, h: 0.75, d: 11 });
    expect(movePart(p, { x: 0.53, y: -0.2 }, 1 / 4)).toMatchObject({ x: 1.5, y: 9.75 });
    expect(resizePart(p, 'x', 'max', 2.1, 1 / 8).w).toBe(22.125);
    const fromLeft = resizePart(p, 'x', 'min', -1, 0);
    expect(fromLeft).toMatchObject({ x: 0, w: 21 });
    expect(resizePart(p, 'y', 'max', -5, 0).h).toBeGreaterThan(0);
  });

  it('places a new part to suit the cabinet and gives it its own name', () => {
    const project = makeProject();
    const cab = designed(project);
    const shelf = partForCabinet('shelf', cab);
    expect(shelf).toMatchObject({ kind: 'shelf', x: 0.75, w: 22.5, adjustable: true }); // default stock when none is given
    expect(shelf.y).toBeGreaterThan(4);
    const withShelf = { ...cab, design: { parts: [...cab.design!.parts, shelf] } };
    expect(partForCabinet('shelf', withShelf).name).toBe('Shelf 2');
    expect(partForCabinet('door', cab)).toMatchObject({ z: 24, slot: 'face', w: 24 });
  });

  it('mirrors to the other side and duplicates beside, not inside', () => {
    const project = makeProject();
    const cab = designed(project);
    const left = cab.design!.parts.find((p) => p.name === 'Left side')!;
    const mirrored = mirrorPart(cab.design!.parts, left, 24);
    expect(mirrored).toMatchObject({ name: 'Right side', x: 24 - left.w });
    const copy = duplicatePart(cab.design!.parts, left);
    expect(copy.x).toBe(left.w + 1);
    expect(copy.id).not.toBe(left.id);
    const door = makePart('door', { hinge: 'left', x: 0, w: 12 });
    expect(mirrorPart([door], door, 24)).toMatchObject({ hinge: 'right', x: 12 });
  });

  it('catches a dragged part against the faces of the others', () => {
    const left = makePart('side', { x: 0, y: 0, z: 0, w: 0.71875, h: 30, d: 24 });
    const shelf = makePart('shelf', { x: 0.9, y: 10, z: 0, w: 20, h: 0.75, d: 23 });
    expect(magnetize(shelf, [left], ['x'], 0.25).x).toBe(0.71875);
    expect(magnetize(shelf, [left], ['x'], 0.1).x).toBe(0.9);
    const grown = magnetizeFace({ ...shelf, x: 0.71875, w: 22.4 }, [{ ...left, x: 23.28125 }], 'x', 'max', 0.25);
    expect(grown.x + grown.w).toBe(23.28125);
  });

  it('flags parts that run into each other, but not a dado-deep housing', () => {
    const a = makePart('side', { x: 0, y: 0, z: 0, w: 0.75, h: 30, d: 24 });
    const housed = makePart('shelf', { x: 0.5, y: 10, z: 0, w: 22, h: 0.75, d: 23 });
    expect(overlappingParts([a, housed])).toHaveLength(0);
    const clash = makePart('shelf', { x: -2, y: 10, z: 0, w: 22, h: 0.75, d: 23 });
    expect(overlappingParts([a, clash])).toHaveLength(1);
  });
});

describe('starting a design from a library cabinet', () => {
  it('turns its drawing into parts that cut much like the original', () => {
    const project = makeProject();
    const preset = CABINET_PRESETS.find((p) => p.key === 'base-door-drawer')!;
    const cab = preset.build(makeCabinet('base', project), project.defaults);
    const { parts, skipped } = designFromCabinet(cab, project);
    expect(skipped).toEqual([]);
    const kinds = parts.map((p) => p.kind);
    expect(kinds.filter((k) => k === 'door')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'drawerFront')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'side')).toHaveLength(2);
    // The toe leg folds back into its side instead of being a second piece.
    const side = parts.find((p) => p.kind === 'side')!;
    expect(side.y).toBe(0);
    expect(side.h).toBe(cab.height);
    expect(partNotches(side, parts)).toHaveLength(1);

    const asDesign = fitCabinetToDesign({ ...cab, design: { parts } });
    expect(asDesign.width).toBeCloseTo(cab.width);
    expect(asDesign.height).toBeCloseTo(cab.height);
    expect(cabinetCounts(asDesign)).toMatchObject({ doors: 2, drawers: 1 });
  });

  it('leaves out shaped corner pieces and says so', () => {
    const project = makeProject();
    const preset = CABINET_PRESETS.find((p) => p.key === 'base-corner-diagonal')!;
    const cab = preset.build(makeCabinet('base', project), project.defaults);
    expect(designFromCabinet(cab, project).skipped.length).toBeGreaterThan(0);
  });
});

describe('My cabinets', () => {
  it('saves a cabinet without its place in the job', () => {
    const project = makeProject();
    const cab = { ...makeCabinet('base', project), wallId: 'w1', along: 48, x: 10, pinned: true };
    const t = templateFrom(cab) as unknown as Record<string, unknown>;
    for (const k of ['id', 'x', 'z', 'wallId', 'along', 'pinned']) expect(t[k]).toBeUndefined();
    expect(t.width).toBe(cab.width);
  });

  it('builds a fresh cabinet for another job, falling back to its own materials', () => {
    const project = makeProject();
    const cab = designed(project);
    const item = makeLibraryCabinet({ ...cab, boxMaterialId: 'not-in-this-job' }, 'Spice pullout');
    const other = makeProject();
    const base = makeCabinet('base', other);
    const made = cabinetFromLibrary(item, base, other);
    expect(made.id).toBe(base.id);
    expect(made.name).toBe('Spice pullout');
    expect(made.boxMaterialId).toBe(other.defaultBoxMaterialId);
    expect(made.design!.parts).toHaveLength(cab.design!.parts.length);
    expect(made.design!.parts[0].id).not.toBe(cab.design!.parts[0].id);
  });

  it('keys saved cabinets apart from the built-in list', () => {
    expect(isLibraryKey(libraryKey('abc'))).toBe(true);
    expect(libraryIdOf(libraryKey('abc'))).toBe('abc');
    expect(isLibraryKey('base-2door')).toBe(false);
  });

  it('cleans up a saved cabinet read back from storage', () => {
    expect(normalizeLibraryCabinet(null)).toBeNull();
    const project = makeProject();
    const item = makeLibraryCabinet(designed(project), 'Box');
    const back = normalizeLibraryCabinet(JSON.parse(JSON.stringify(item)), item.id)!;
    expect(back.cabinet.design!.parts).toHaveLength(item.cabinet.design!.parts.length);
  });
});

describe('squaring blocks in a designed cabinet', () => {
  const withBlocks = () => {
    const project = makeProject('Braces');
    project.defaults.cornerBlocks = true;
    const cab = makeCabinet('base', project, { width: 30 });
    project.cabinets = [cab];
    return { project, cab };
  };

  it('carry over as braces when a cabinet is broken into parts', () => {
    const { project, cab } = withBlocks();
    const made = designFromCabinet(cab, project);
    const blocks = made.parts.filter((p) => p.kind === 'block');
    expect(blocks).toHaveLength(2);
    expect(made.skipped.some((s) => /block/i.test(s))).toBe(false);
    const shape = cornerBlockShape(specFor(cab, project.defaults));
    for (const b of blocks) {
      expect(b.braceGap).toBeCloseTo(shape.gap, 6);
      expect(b.w).toBeCloseTo(shape.reach, 6);
      expect(b.d).toBeCloseTo(shape.reach, 6);
    }
    // The designed cabinet draws them to the same outline and cuts the same parts.
    const designed: Cabinet = { ...cab, design: { parts: made.parts } };
    const drawn = buildCabinetGeometry(designed, project).filter((b) => b.role === 'block');
    const recipe = buildCabinetGeometry(cab, project).filter((b) => b.role === 'block');
    expect(drawn).toHaveLength(2);
    const outline = (bs: typeof drawn) => bs.map((b) => b.polygon!.map(([x, z]) => [+x.toFixed(4), +z.toFixed(4)])).sort();
    expect(outline(drawn)).toEqual(outline(recipe));
    const cut = generateCabinetParts(designed, project).parts.filter((p) => p.category === 'cornerBlock');
    const total = cut.reduce((n, p) => n + p.qty, 0);
    expect(total).toBe(2);
    for (const p of cut) {
      // The cut list rounds to the nearest 1/32".
      expect(Math.abs(p.length - shape.longEdge)).toBeLessThan(1 / 32);
      expect(Math.abs(p.width - shape.rip)).toBeLessThan(1 / 32);
    }
  });

  it('start a from-scratch base when the job uses them, and leave walls without', () => {
    const base = starterDesign('base', { width: 30, height: 34.5, depth: 24 }, 0.75, 0.25, { rip: 4, gap: 2 });
    const braces = base.parts.filter((p) => p.kind === 'block');
    expect(braces).toHaveLength(2);
    expect(braces.every((p) => p.braceGap === 2 && p.y === 34.5 - 0.75)).toBe(true);
    expect(starterDesign('base', { width: 30, height: 34.5, depth: 24 }).parts.some((p) => p.kind === 'block')).toBe(false);
    expect(starterDesign('wall', { width: 30, height: 30, depth: 12 }, 0.75, 0.25, { rip: 4, gap: 2 }).parts.some((p) => p.kind === 'block')).toBe(false);
  });

  it('add a block in the designer as a brace in the back corner', () => {
    const p = partForCabinet('block', { width: 30, height: 34.5, depth: 24, type: 'base' });
    expect(p.braceGap).toBe(2);
    expect(p.h).toBe(0.75);
    expect(p.y).toBeCloseTo(34.5 - 0.75, 6);
  });

  it('turn to suit the corner they sit in', () => {
    const { project, cab } = withBlocks();
    const right = makePart('block', { x: 30 - 0.75 - 8, y: 33.75, z: 1, w: 8, h: 0.75, d: 8, braceGap: 2 });
    const drawn = buildCabinetGeometry({ ...cab, design: { parts: [right] } }, project)[0];
    // The open corner is at the right side and the back.
    const pts = drawn.polygon!;
    expect(pts.some(([x, z]) => x === 30 - 0.75 && z === 1 + 2)).toBe(true);
    expect(pts.some(([x, z]) => x === 30 - 0.75 - 2 && z === 1)).toBe(true);
  });

  it('keep the brace through save and load, and only on blocks', () => {
    const brace = makePart('block', { braceGap: 2, w: 8, d: 8, h: 0.75 });
    const shelf = { ...makePart('shelf'), braceGap: 2 } as CustomPart;
    const back = normalizeDesign(JSON.parse(JSON.stringify({ parts: [brace, shelf] })))!;
    expect(back.parts[0].braceGap).toBe(2);
    expect('braceGap' in back.parts[1]).toBe(false);
  });

  it('cut a plain block at its own size', () => {
    const { project, cab } = withBlocks();
    const plain = makePart('block', { w: 3, h: 3, d: 3, grain: 'none' });
    const { inputs } = customPartInputs({ ...cab, design: { parts: [plain] } }, project, specFor(cab, project.defaults));
    expect(inputs[0]).toMatchObject({ length: 3, width: 3 });
  });
});

describe('face frame and material thickness on designed parts', () => {
  /** A face frame base with paint-grade poplar frames, as a shop builds it. */
  function poplarFrameProject() {
    const project = makeProject();
    project.defaults.construction = 'faceFrame';
    const cab = makeCabinet('base', project, { width: 30 });
    cab.faceMaterialId = 'lbr-poplar-44';
    return { project, cab };
  }
  const frameParts = (c: Cabinet) =>
    c.design!.parts.filter((p) => p.kind === 'faceFrameStile' || p.kind === 'faceFrameRail');

  it('the recipe 3D view and cut list agree on frame thickness', () => {
    const { project, cab } = poplarFrameProject();
    const frames = buildCabinetGeometry(cab, project).filter((b) => b.role === 'frame');
    expect(frames.length).toBeGreaterThan(0);
    for (const b of frames) expect(Math.min(...b.size)).toBeCloseTo(project.defaults.frameThickness);
    const cut = generateCabinetParts(cab, project).parts.filter((p) => p.category.startsWith('faceFrame'));
    expect(cut.length).toBeGreaterThan(0);
    for (const p of cut) expect(p.thickness).toBeCloseTo(project.defaults.frameThickness);
  });

  it('breaking a cabinet into parts leaves no thickness warnings on 13/16" poplar frames', () => {
    const { project, cab } = poplarFrameProject();
    const made = designFromCabinet(cab, project);
    const dc = fitCabinetToDesign({ ...cab, design: { parts: made.parts } });
    const { parts, warnings } = generateCabinetParts(dc, project);
    expect(warnings.filter((w) => w.includes('thick'))).toEqual([]);
    for (const p of frameParts(dc)) expect(p.d).toBeCloseTo(0.75);
    for (const p of parts.filter((x) => x.category.startsWith('faceFrame'))) expect(p.thickness).toBeCloseTo(0.75);
  });

  it('frames follow the face frame thickness setting', () => {
    const { project, cab } = poplarFrameProject();
    project.defaults.frameThickness = 7 / 8;
    const made = designFromCabinet(cab, project);
    const dc = fitCabinetToDesign({ ...cab, design: { parts: made.parts } });
    for (const p of frameParts(dc)) expect(p.d).toBeCloseTo(7 / 8);
    expect(generateCabinetParts(dc, project).warnings.filter((w) => w.includes('thick'))).toEqual([]);
  });

  it('a frame piece drawn off the frame thickness is flagged against the frame setting, not the board', () => {
    const { project, cab } = poplarFrameProject();
    const made = designFromCabinet(cab, project);
    const parts = made.parts.map((p) => (p.name === 'Stile 1' ? { ...p, z: p.z + p.d - 1, d: 1 } : p));
    const dc = fitCabinetToDesign({ ...cab, design: { parts } });
    const w = generateCabinetParts(dc, project).warnings.filter((x) => x.includes('thick'));
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/"Stile 1" is drawn 1" thick but face frames are 3\/4"/);
    expect(w[0]).not.toMatch(/13\/16/);
  });

  it('matching thickness fixes every flagged part and keeps its front face', () => {
    const { project, cab } = poplarFrameProject();
    const made = designFromCabinet(cab, project);
    const front = (p: CustomPart) => p.z + p.d;
    const parts = made.parts.map((p) =>
      p.kind === 'faceFrameStile' || p.kind === 'faceFrameRail' ? { ...p, z: front(p) - 13 / 16, d: 13 / 16 } : p,
    );
    const dc = fitCabinetToDesign({ ...cab, design: { parts } });
    const spec = { construction: 'faceFrame' as const, frameThickness: 0.75 };
    expect(thicknessMismatch(dc, frameParts(dc)[0], project, spec)).not.toBeNull();

    const fixed = matchStockThickness(dc, project, spec);
    expect(fixed.changed).toBe(frameParts(dc).length);
    const after = fitCabinetToDesign({ ...dc, design: { parts: fixed.parts } });
    expect(generateCabinetParts(after, project).warnings.filter((w) => w.includes('thick'))).toEqual([]);
    const frontBefore = new Map(frameParts(dc).map((p) => [p.id, front(p)]));
    for (const p of frameParts(after)) {
      expect(p.d).toBeCloseTo(0.75);
      expect(front(p)).toBeCloseTo(frontBefore.get(p.id)!);
    }
    // Parts that were right come back as they were.
    const untouched = fixed.parts.filter((p, i) => p === dc.design!.parts[i]);
    expect(untouched.length).toBe(dc.design!.parts.length - fixed.changed);
  });

  it('a part cut from lumber follows its actual thickness, which a shop can change', () => {
    const { project, cab } = poplarFrameProject();
    const shelf = makePart('shelf', { x: 1, y: 10, z: 1, w: 20, h: 13 / 16, d: 10, materialId: 'lbr-poplar-44' });
    const spec = { construction: 'faceFrame' as const, frameThickness: 0.75 };
    expect(partStockThickness(cab, shelf, project, spec)).toBeCloseTo(13 / 16);
    const poplar = project.materials.find((m) => m.id === 'lbr-poplar-44') as { actualThickness: number };
    poplar.actualThickness = 0.75;
    expect(partStockThickness(cab, shelf, project, spec)).toBeCloseTo(0.75);
    // A shelf low in the cabinet keeps its bottom face.
    const fitted = withThickness(shelf, 0.75, { width: 30, height: 34.5, depth: 24 });
    expect(fitted.h).toBeCloseTo(0.75);
    expect(fitted.y).toBeCloseTo(10);
  });
});

describe('toe notch on a base broken into parts', () => {
  for (const construction of ['frameless', 'faceFrame'] as const) {
    it(`cuts the side around the toe kick, with no overlap warnings (${construction})`, () => {
      const project = makeProject();
      project.defaults.construction = construction;
      const cab = makeCabinet('base', project, { width: 30 });
      const made = designFromCabinet(cab, project);
      const dc = fitCabinetToDesign({ ...cab, design: { parts: made.parts } });
      const parts = dc.design!.parts;
      const kick = parts.find((p) => p.kind === 'toeKick')!;
      const sides = parts.filter((p) => p.kind === 'side');
      expect(sides).toHaveLength(2);
      for (const side of sides) {
        const notches = partNotches(side, parts);
        expect(notches).toHaveLength(1);
        const n = notches[0].notch;
        // Floor up to the top of the kick, front edge back to the back of the board.
        const up = n.uEnd === 'min' ? n.u : n.v;
        const back = n.uEnd === 'min' ? n.v : n.u;
        expect(up).toBeCloseTo(kick.y + kick.h - side.y);
        expect(back).toBeCloseTo(side.z + side.d - kick.z);
      }
      const { parts: cut, warnings } = generateCabinetParts(dc, project);
      expect(warnings.filter((w) => w.includes('overlap'))).toEqual([]);
      const cutSides = cut.filter((p) => p.category === 'side');
      for (const p of cutSides) {
        expect(p.notches).toHaveLength(1);
        expect(p.notes).toMatch(/Notch the bottom front corner .* for the Toe kick/);
      }
      // The 3D drawing cuts the notch out too.
      const drawn = buildCabinetGeometry(dc, project).filter((b) => sides.some((s) => s.id === b.partId));
      for (const b of drawn) expect(b.profile?.notches).toHaveLength(1);
    });
  }

  it('leaves a toe kick that does not cross the side alone', () => {
    const project = makeProject();
    const side = makePart('side', { x: 0, y: 0, z: 0, w: 0.75, h: 34.5, d: 24 });
    const kick = makePart('toeKick', { x: 1, y: 0, z: 20, w: 20, h: 4, d: 0.75 });
    expect(partNotches(side, [side, kick])).toEqual([]);
    void project;
  });
});
