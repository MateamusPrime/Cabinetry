// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { makeProject } from '../defaults';
import { applyStandards, makeProjectFrom, standardsDiffer, standardsFrom } from '../shopStandards';
import { readStandards, STANDARDS_KEY, useShopStandards } from '../../store/shopStandards';
import { useProject } from '../../store/useProject';
import type { SheetMaterial } from '../types';

/**
 * Shop standards: a shop's own way of building, saved once and used to start
 * every new job, so nobody re-enters reveals, joinery and prices per job.
 */

const shopWay = () => {
  const p = makeProject('Shop');
  p.defaults.carcassJoinery = 'dado';
  p.defaults.stretcherWidth = 3.5;
  p.defaults.cornerBlocks = true;
  p.labor.shopRatePerHour = 95;
  p.pricing.sheetWasteFactor = 0.2;
  (p.materials.find((m) => m.id === 'ply-prefin-maple-34') as SheetMaterial).costPerSheet = 123;
  p.crown.enabled = true;
  p.room.walls[0].height = 999;
  p.cabinets = [];
  return p;
};

beforeEach(() => {
  localStorage.clear();
  useShopStandards.setState({ record: null, cloud: 'local' });
});

describe('shop standards', () => {
  it('carry how a job is built and priced, not the room or the cabinets', () => {
    const std = standardsFrom(shopWay()) as Record<string, unknown>;
    expect(std.defaults).toMatchObject({ carcassJoinery: 'dado', stretcherWidth: 3.5, cornerBlocks: true });
    expect(std.labor).toMatchObject({ shopRatePerHour: 95 });
    expect(std).not.toHaveProperty('room');
    expect(std).not.toHaveProperty('cabinets');
    expect(std).not.toHaveProperty('view');
    expect(std).not.toHaveProperty('name');
  });

  it('start a new job from them', () => {
    const p = makeProjectFrom('Miller Kitchen', standardsFrom(shopWay()));
    expect(p.name).toBe('Miller Kitchen');
    expect(p.defaults.carcassJoinery).toBe('dado');
    expect(p.defaults.stretcherWidth).toBe(3.5);
    expect(p.labor.shopRatePerHour).toBe(95);
    expect(p.pricing.sheetWasteFactor).toBe(0.2);
    expect((p.materials.find((m) => m.id === 'ply-prefin-maple-34') as SheetMaterial).costPerSheet).toBe(123);
    expect(p.crown.enabled).toBe(true);
    // The room is the job's own.
    expect(p.room.walls[0].height).toBe(makeProject().room.walls[0].height);
    expect(makeProjectFrom('Plain', null).defaults.carcassJoinery).toBe(makeProject().defaults.carcassJoinery);
  });

  it('keep price list items only the job has, and fill settings older standards lack', () => {
    const job = makeProject('Job');
    job.materials.push({ ...(job.materials[0] as SheetMaterial), id: 'job-only', name: 'Job only' });
    const std = standardsFrom(shopWay()) as Partial<ReturnType<typeof standardsFrom>>;
    // Saved by an older version, before the corner hole existed.
    const old = JSON.parse(JSON.stringify(std));
    delete old.defaults.cornerBlockGap;
    delete old.lightRail;
    const out = applyStandards(job, old);
    expect(out.materials.some((m) => m.id === 'job-only')).toBe(true);
    expect(out.defaults.cornerBlockGap).toBe(job.defaults.cornerBlockGap);
    expect(out.lightRail).toEqual(job.lightRail);
    expect(out.defaults.carcassJoinery).toBe('dado');
    // A default material the job doesn't stock is not pointed at.
    expect(applyStandards(job, { defaultBoxMaterialId: 'gone' }).defaultBoxMaterialId).toBe(job.defaultBoxMaterialId);
  });

  it('say whether a job matches them', () => {
    const std = standardsFrom(shopWay());
    expect(standardsDiffer(makeProject(), std)).toBe(true);
    expect(standardsDiffer(makeProjectFrom('x', std), std)).toBe(false);
  });
});

describe('the saved standards', () => {
  it('are kept in the browser, and a clear is kept as a record too', () => {
    expect(useShopStandards.getState().set(standardsFrom(shopWay()))).toBeNull();
    expect(readStandards()?.data?.defaults.carcassJoinery).toBe('dado');
    useShopStandards.getState().set(null);
    const r = readStandards();
    expect(r?.data).toBeNull();
    expect(r?.savedAt).toBeTruthy();
    localStorage.setItem(STANDARDS_KEY, 'not json');
    expect(readStandards()).toBeNull();
  });

  it('start every new job, from Start Over and from the Jobs panel', () => {
    useShopStandards.getState().set(standardsFrom(shopWay()));
    useProject.getState().newProject('Fresh');
    expect(useProject.getState().project.defaults.carcassJoinery).toBe('dado');
    expect(useProject.getState().newJob('Jones', 'Jones family')).toBeNull();
    const p = useProject.getState().project;
    expect(p.name).toBe('Jones');
    expect(p.client).toBe('Jones family');
    expect(p.labor.shopRatePerHour).toBe(95);

    useShopStandards.getState().set(null);
    useProject.getState().newProject('Plain');
    expect(useProject.getState().project.defaults.carcassJoinery).toBe(makeProject().defaults.carcassJoinery);
  });

  it('can be put into a job that has drifted, keeping its cabinets and room', () => {
    useProject.getState().newProject('Drifted');
    useProject.getState().addCabinet('base-1door');
    const before = useProject.getState().project;
    useShopStandards.getState().set(standardsFrom(shopWay()));
    useProject.getState().applyShopStandards();
    const after = useProject.getState().project;
    expect(after.defaults.carcassJoinery).toBe('dado');
    expect(after.id).toBe(before.id);
    expect(JSON.stringify(after.cabinets)).toBe(JSON.stringify(before.cabinets));
    expect(after.room).toEqual(before.room);
  });
});
