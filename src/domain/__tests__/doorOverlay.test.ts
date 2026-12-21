import { describe, expect, it } from 'vitest';
import { makeCabinet, makeProject } from '../defaults';
import { computeFaceLayout, crownContext, generateCabinetParts, specFor } from '../partsGenerator';
import type { Cabinet, DoorMount, Project } from '../types';

/**
 * On a face frame the overlay is a measurement: a 1/2" overlay door laps
 * 1/2" onto the frame on every side, so it is 1" wider and taller than its
 * opening. A cabinet can set its own amount.
 */

function setup(mount: DoorMount, overrides: Partial<Cabinet> = {}): { project: Project; cab: Cabinet } {
  const project = makeProject('Overlay test');
  project.defaults.construction = 'faceFrame';
  project.defaults.doorMount = mount;
  project.defaults.overlay = 1 / 2;
  const cab = makeCabinet('base', project, { width: 30, doorCount: 1, drawers: [], ...overrides });
  project.cabinets = [cab];
  return { project, cab };
}

const door = (project: Project, cab: Cabinet) => {
  const spec = specFor(cab, project.defaults);
  return computeFaceLayout(cab, spec, project.materials, crownContext(cab, project)).openings.find(
    (o) => o.kind === 'door',
  )!;
};

describe('face frame door overlay', () => {
  it('laps the set amount on each side', () => {
    const { project, cab } = setup('fullOverlay');
    const d = door(project, cab);
    expect(d.frontWidth - d.openingWidth).toBeCloseTo(1);
    expect(d.frontHeight - d.openingHeight).toBeCloseTo(1);
  });

  it('can be set per cabinet without touching the job', () => {
    const { project, cab } = setup('fullOverlay', { overlay: 1.25 });
    const d = door(project, cab);
    expect(d.frontWidth - d.openingWidth).toBeCloseTo(2.5);
    expect(project.defaults.overlay).toBe(0.5);
  });

  it('keeps the old half overlay at half the amount, so saved jobs are unchanged', () => {
    const { project, cab } = setup('halfOverlay');
    const d = door(project, cab);
    expect(d.frontWidth - d.openingWidth).toBeCloseTo(0.5);
  });

  it('names the overlay on the cut list', () => {
    const { project, cab } = setup('fullOverlay');
    const p = generateCabinetParts(cab, project).parts.find((x) => x.name === 'Door');
    expect(p?.notes).toBe('1/2" overlay on face frame');
  });
});
