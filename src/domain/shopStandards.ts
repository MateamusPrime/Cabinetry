import { makeProject } from './defaults';
import type { Project } from './types';

/**
 * Shop standards: the settings a shop builds every job with, saved once and
 * used as the starting point for each new job.
 *
 * They cover how cabinets are built and priced — construction, default
 * materials, the material and hardware price lists, finishes, labour and
 * pricing, crown and light rail. The room, the cabinets and how the render is
 * coloured stay with each job.
 */

export const STANDARDS_KEYS = [
  'defaults',
  'defaultBoxMaterialId',
  'defaultFaceMaterialId',
  'defaultBackMaterialId',
  'defaultDrawerBoxMaterialId',
  'defaultDrawerBottomMaterialId',
  'defaultEdgebandId',
  'materials',
  'hardware',
  'finishes',
  'selectedFinishId',
  'labor',
  'pricing',
  'crown',
  'lightRail',
] as const satisfies readonly (keyof Project)[];

export type ShopStandards = Pick<Project, (typeof STANDARDS_KEYS)[number]>;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The standards a job carries right now. */
export function standardsFrom(project: Project): ShopStandards {
  const out = {} as Record<string, unknown>;
  for (const k of STANDARDS_KEYS) out[k] = clone(project[k]);
  return out as ShopStandards;
}

/**
 * Lists matched by id: the standard's entries win, and entries only the job
 * has are kept, because its cabinets may still point at them.
 */
function mergeById<T extends { id: string }>(job: T[], std: T[] | undefined): T[] {
  if (!Array.isArray(std)) return job;
  const ids = new Set(std.map((x) => x.id));
  return [...clone(std), ...job.filter((x) => !ids.has(x.id))];
}

/**
 * A copy of `project` with the standards applied. Settings missing from the
 * standards (saved by an older version of the app) keep the job's values.
 */
export function applyStandards(project: Project, std: Partial<ShopStandards>): Project {
  const p = clone(project);
  if (std.defaults) p.defaults = { ...p.defaults, ...clone(std.defaults) };
  if (std.labor) p.labor = { ...p.labor, ...clone(std.labor) };
  if (std.pricing) p.pricing = { ...p.pricing, ...clone(std.pricing) };
  if (std.crown) p.crown = { ...p.crown, ...clone(std.crown) };
  if (std.lightRail) p.lightRail = { ...p.lightRail, ...clone(std.lightRail) };
  p.materials = mergeById(p.materials, std.materials);
  p.hardware = mergeById(p.hardware, std.hardware);
  p.finishes = mergeById(p.finishes, std.finishes);

  const hasMaterial = (id: unknown) => typeof id === 'string' && p.materials.some((m) => m.id === id);
  for (const k of [
    'defaultBoxMaterialId',
    'defaultFaceMaterialId',
    'defaultBackMaterialId',
    'defaultDrawerBoxMaterialId',
    'defaultDrawerBottomMaterialId',
    'defaultEdgebandId',
  ] as const) {
    if (hasMaterial(std[k])) p[k] = std[k] as string;
  }
  if (typeof std.selectedFinishId === 'string' && p.finishes.some((f) => f.id === std.selectedFinishId)) {
    p.selectedFinishId = std.selectedFinishId;
  }
  return p;
}

/** A new, empty job that starts from the standards when there are any. */
export function makeProjectFrom(name: string, std: Partial<ShopStandards> | null): Project {
  const p = makeProject(name);
  return std ? applyStandards(p, std) : p;
}

/** True when applying the standards would change anything in the job. */
export function standardsDiffer(project: Project, std: Partial<ShopStandards>): boolean {
  const mine = standardsFrom(applyStandards(project, std));
  return JSON.stringify(mine) !== JSON.stringify(standardsFrom(project));
}
