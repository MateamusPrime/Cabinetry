import type { Cabinet, CabinetType, Project } from './types';
import { normalizeDesign } from './customDesign';
import { findMaterial } from './materials';

/**
 * My cabinets: cabinets a user has saved to reuse on any job.
 *
 * What is saved is the cabinet itself (size, doors, drawers, shelves, sink,
 * materials, joinery, finished ends, or a hand-built design) without anything
 * that ties it to one job: where it sits, which wall, what it rides on.
 */

/** A saved cabinet, ready to drop into a run. */
export interface LibraryCabinet {
  id: string;
  name: string;
  type: CabinetType;
  /** The cabinet as saved, with no place in any job. */
  cabinet: CabinetTemplate;
  createdAt: string;
  updatedAt: string;
}

/** Fields that only mean something inside the job a cabinet came from. */
const PLACEMENT_KEYS = ['id', 'x', 'z', 'rotation', 'wallId', 'along', 'pinned', 'overAppliance', 'excluded'] as const;
export type CabinetTemplate = Omit<Cabinet, (typeof PLACEMENT_KEYS)[number]>;

/** Key a saved cabinet goes by in the add, insert and replace lists. */
export const LIBRARY_KEY_PREFIX = 'my:';
export const libraryKey = (id: string) => `${LIBRARY_KEY_PREFIX}${id}`;
export const isLibraryKey = (key: string) => key.startsWith(LIBRARY_KEY_PREFIX);
export const libraryIdOf = (key: string) => key.slice(LIBRARY_KEY_PREFIX.length);

const newId = () => `lib${Math.random().toString(36).slice(2, 10)}`;

export function templateFrom(cab: Cabinet): CabinetTemplate {
  const copy: Record<string, unknown> = JSON.parse(JSON.stringify(cab));
  for (const k of PLACEMENT_KEYS) delete copy[k];
  // A wall cabinet's height above the floor is re-worked to line up with the
  // run it joins, so it is not part of what makes the cabinet what it is.
  if (cab.type === 'wall') delete copy.mountHeight;
  return copy as unknown as CabinetTemplate;
}

export function makeLibraryCabinet(cab: Cabinet, name: string, now = new Date().toISOString()): LibraryCabinet {
  return {
    id: newId(),
    name: name.trim() || cab.name,
    type: cab.type,
    cabinet: templateFrom(cab),
    createdAt: now,
    updatedAt: now,
  };
}

const MATERIAL_FIELDS = [
  ['boxMaterialId', 'defaultBoxMaterialId'],
  ['faceMaterialId', 'defaultFaceMaterialId'],
  ['backMaterialId', 'defaultBackMaterialId'],
  ['drawerBoxMaterialId', 'defaultDrawerBoxMaterialId'],
  ['drawerBottomMaterialId', 'defaultDrawerBottomMaterialId'],
  ['edgebandId', 'defaultEdgebandId'],
] as const;

/**
 * A fresh cabinet from a saved one, for this job. Ids are new so two copies
 * never collide, and any material this job doesn't stock falls back to the
 * job's own default for that slot rather than pointing at nothing.
 */
export function cabinetFromLibrary(item: LibraryCabinet, base: Cabinet, project: Pick<Project, 'materials'> & Partial<Project>): Cabinet {
  const t = JSON.parse(JSON.stringify(item.cabinet)) as CabinetTemplate;
  const cab: Cabinet = {
    ...base,
    ...t,
    id: base.id,
    type: item.type,
    name: item.name,
    x: base.x,
    z: base.z,
    rotation: base.rotation,
    mountHeight: t.mountHeight ?? base.mountHeight,
    drawers: (t.drawers ?? []).map((d) => ({ ...d, id: Math.random().toString(36).slice(2, 10) })),
  };
  for (const [field, fallback] of MATERIAL_FIELDS) {
    const id = cab[field];
    if (id && !findMaterial(project.materials, id)) {
      (cab as unknown as Record<string, unknown>)[field] = (project as Record<string, unknown>)[fallback] ?? base[field];
    }
  }
  if (t.design) {
    const design = normalizeDesign(t.design)!;
    cab.design = {
      parts: design.parts.map((p) => ({
        ...p,
        id: `cp${Math.random().toString(36).slice(2, 9)}`,
        materialId: p.materialId && findMaterial(project.materials, p.materialId) ? p.materialId : undefined,
      })),
    };
  }
  return cab;
}

const TYPES: CabinetType[] = ['base', 'wall', 'tall', 'vanity', 'filler'];

/** Clean up a saved cabinet read from storage or another device. */
export function normalizeLibraryCabinet(raw: unknown, id?: string): LibraryCabinet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<LibraryCabinet>;
  if (!r.cabinet || typeof r.cabinet !== 'object') return null;
  const type = TYPES.includes(r.type as CabinetType) ? (r.type as CabinetType) : ((r.cabinet.type as CabinetType) ?? 'base');
  const now = new Date(0).toISOString();
  return {
    id: id ?? (typeof r.id === 'string' && r.id ? r.id : newId()),
    name: typeof r.name === 'string' && r.name ? r.name : r.cabinet.name || 'Saved cabinet',
    type,
    cabinet: { ...r.cabinet, type, design: r.cabinet.design ? normalizeDesign(r.cabinet.design) : undefined },
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
  };
}

/** One line on what a saved cabinet is, for the add list. */
export function describeLibraryCabinet(item: LibraryCabinet): string {
  const c = item.cabinet;
  const size = `${c.width}" W × ${c.height}" H × ${c.depth}" D`;
  if (c.design) return `${size}, ${c.design.parts.length} hand-built parts`;
  const bits: string[] = [];
  if (c.doorCount) bits.push(`${c.doorCount} door${c.doorCount > 1 ? 's' : ''}`);
  if (c.drawers?.length) bits.push(`${c.drawers.length} drawer${c.drawers.length > 1 ? 's' : ''}`);
  if (c.shelfCount) bits.push(`${c.shelfCount} shelf${c.shelfCount > 1 ? 'ves' : ''}`);
  return bits.length ? `${size}, ${bits.join(', ')}` : size;
}
