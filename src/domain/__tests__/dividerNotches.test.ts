import { describe, expect, it } from 'vitest';
import type { Cabinet, CustomPart, Project } from '../types';
import { makeCabinet, makeProject } from '../defaults';
import {
  fitCabinetToDesign,
  fitDivider,
  makePart,
  overlappingParts,
  partForCabinet,
  partNotches,
  starterDesign,
} from '../customDesign';
import { generateCabinetParts } from '../partsGenerator';
import { buildCabinetGeometry } from '../geometry';
import { buildTakeoff, placementOutline } from '../nesting';
import { sheetToDxf } from '../dxf';
import { materialThickness } from '../materials';
import { notchedOutline } from '../notches';
import { formatFrac } from '../units';

function starterBase(project: Project): { cab: Cabinet; t: number; bt: number } {
  const base = makeCabinet('base', project, { width: 30, height: 34.5, depth: 24 });
  const t = materialThickness(project.materials, base.boxMaterialId);
  const bt = materialThickness(project.materials, base.backMaterialId);
  const cab = fitCabinetToDesign({ ...base, design: starterDesign('base', base, t, bt) });
  return { cab, t, bt };
}

function withDivider(project: Project) {
  const { cab, t, bt } = starterBase(project);
  const divider = partForCabinet('divider', cab, t);
  const parts = [...cab.design!.parts, divider];
  return { cab: { ...cab, design: { parts } }, divider, parts, t, bt };
}

describe('notched outline', () => {
  it('steps in around each notched corner and leaves the others square', () => {
    const pts = notchedOutline(10, 20, [{ uEnd: 'max', vEnd: 'max', u: 1, v: 4 }]);
    expect(pts).toEqual([
      [0, 0],
      [10, 0],
      [10, 16],
      [9, 16],
      [9, 20],
      [0, 20],
    ]);
    expect(notchedOutline(10, 20, [])).toHaveLength(4);
  });
});

describe('a divider in a designed base', () => {
  it('stands on the bottom, as tall as the sides, from the face of the back to the front', () => {
    const project = makeProject();
    const { cab, divider, bt, t } = withDivider(project);
    const side = cab.design!.parts.find((p) => p.name === 'Left side')!;
    const bottom = cab.design!.parts.find((p) => p.kind === 'bottom')!;
    expect(divider.y).toBeCloseTo(bottom.y + bottom.h);
    expect(divider.y + divider.h).toBeCloseTo(side.y + side.h);
    expect(divider.z).toBeCloseTo(bt);
    expect(divider.z + divider.d).toBeCloseTo(side.z + side.d);
    expect(divider.w).toBeCloseTo(t);
  });

  it('is notched around the front stretcher and the back stretcher', () => {
    const project = makeProject();
    const { divider, parts, t } = withDivider(project);
    const notches = partNotches(divider, parts);
    expect(notches).toHaveLength(2);
    const front = notches.find((n) => n.forName === 'Front stretcher')!;
    const back = notches.find((n) => n.forName === 'Back stretcher')!;
    // Divider thickness runs side to side, so the face is up-and-down by front-to-back.
    expect(front.uAxis).toBe('y');
    expect(front.vAxis).toBe('z');
    // Front stretcher lies flat: 3/4" down, 4" back from the top front corner.
    expect(front.notch).toMatchObject({ uEnd: 'max', vEnd: 'max' });
    expect(front.notch.u).toBeCloseTo(t);
    expect(front.notch.v).toBeCloseTo(4);
    // Back stretcher stands on edge: 4" down, 3/4" forward from the top back corner.
    expect(back.notch).toMatchObject({ uEnd: 'max', vEnd: 'min' });
    expect(back.notch.u).toBeCloseTo(4);
    expect(back.notch.v).toBeCloseTo(t);
  });

  it('does not count the stretchers it is notched around as overlaps', () => {
    const project = makeProject();
    const { parts } = withDivider(project);
    expect(overlappingParts(parts)).toEqual([]);
  });

  it('still flags a stretcher that crosses it away from a corner', () => {
    const project = makeProject();
    const { divider, parts } = withDivider(project);
    // A stretcher across the middle of the depth would need a slot, not a notch.
    const mid = makePart('stretcher', { name: 'Mid stretcher', x: 0.75, y: divider.y + divider.h - 0.75, z: 10, w: 28.5, h: 0.75, d: 4 });
    expect(partNotches(divider, [...parts, mid]).map((n) => n.forName)).not.toContain('Mid stretcher');
    expect(overlappingParts([...parts, mid]).some(([a, b]) => [a.name, b.name].includes('Mid stretcher'))).toBe(true);
  });

  it('cuts at full height on the cut list, with the notches noted and carried to the DXF', () => {
    const project = makeProject();
    const { cab, divider, t } = withDivider(project);
    const tt = formatFrac(t, 32);
    const { parts, warnings } = generateCabinetParts(cab, project);
    expect(warnings).toEqual([]);
    const cut = parts.find((p) => p.name === 'Divider')!;
    expect(cut.length).toBeCloseTo(divider.h);
    expect(cut.width).toBeCloseTo(divider.d);
    expect(cut.notes).toContain(`Notch the top front corner ${tt}" down x 4" back for the Front stretcher`);
    expect(cut.notes).toContain(`Notch the top back corner 4" down x ${tt}" forward for the Back stretcher`);
    // Grain runs up and down, so length is the height and width the depth.
    expect(cut.notches).toHaveLength(2);
    expect(cut.notches).toContainEqual({ uEnd: 'max', vEnd: 'max', u: t, v: 4 });
    expect(cut.notches).toContainEqual({ uEnd: 'max', vEnd: 'min', u: 4, v: t });

    const takeoff = buildTakeoff(parts, project.materials, project.defaults.kerf, project.defaults.sheetTrim, 0.15, () => undefined);
    const nest = takeoff.sheetResults.find((n) => n.sheets.some((s) => s.placements.some((pl) => pl.name === 'Divider')))!;
    const sheet = nest.sheets.find((s) => s.placements.some((pl) => pl.name === 'Divider'))!;
    const placed = sheet.placements.find((pl) => pl.name === 'Divider')!;
    const outline = placementOutline(placed)!;
    expect(outline).toHaveLength(8);
    // Every corner of the outline stays inside the part's place on the sheet.
    for (const [x, y] of outline) {
      expect(x).toBeGreaterThanOrEqual(placed.x - 1e-9);
      expect(x).toBeLessThanOrEqual(placed.x + placed.w + 1e-9);
      expect(y).toBeGreaterThanOrEqual(placed.y - 1e-9);
      expect(y).toBeLessThanOrEqual(placed.y + placed.h + 1e-9);
    }
    const dxf = sheetToDxf(sheet);
    // Sheet outline (4) plus the divider's eight corners all land in the file.
    expect(dxf.split('\nVERTEX\n').length - 1).toBeGreaterThanOrEqual(8);
  });

  it('draws the notches in 3D', () => {
    const project = makeProject();
    const { cab, divider } = withDivider(project);
    const box = buildCabinetGeometry(cab, project).find((b) => b.partId === divider.id)!;
    expect(box.profile?.thick).toBe('x');
    expect(box.profile?.notches).toHaveLength(2);
    // The stretchers it passes stay plain boxes.
    const stretcher = buildCabinetGeometry(cab, project).find((b) => b.label === 'Front stretcher')!;
    expect(stretcher.profile).toBeUndefined();
  });

  it('fits a short divider back to full height and depth, keeping its place across', () => {
    const project = makeProject();
    const { parts, divider } = withDivider(project);
    const short: CustomPart = { ...divider, x: 8, y: divider.y + 2, h: divider.h - 6, z: 3, d: divider.d - 5 };
    const fit = fitDivider(short, parts.filter((p) => p.id !== divider.id).concat(short));
    expect(fit).toMatchObject({ x: 8, y: divider.y, h: divider.h, z: divider.z, d: divider.d });
  });
});
