import type { BackStyle, CarcassJoinery, ConstructionSpec, JoineryKey, TopStyle } from '../domain/types';
import { formatFrac } from '../domain/units';

/** Shared by Settings and the cabinet editor so the two always read alike. */
export const BACK_STYLE_OPTIONS: { value: BackStyle; label: string }[] = [
  { value: 'rabbeted', label: 'Rabbeted into sides' },
  { value: 'dadoed', label: 'Dadoed' },
  { value: 'applied', label: 'Applied to rear edges' },
  { value: 'none', label: 'No back' },
];

export const CARCASS_JOINERY_OPTIONS: { value: CarcassJoinery; label: string }[] = [
  { value: 'butt', label: 'Butt jointed and fastened' },
  { value: 'dado', label: 'Housed in a dado' },
];

export const BASE_TOP_OPTIONS: { value: TopStyle; label: string }[] = [
  { value: 'stretchers', label: 'Front + rear stretchers' },
  { value: 'full', label: 'Full top panel' },
];

export const CORNER_BLOCK_HINT =
  'A back glued into a rabbet or dado already squares the box. Blocks are worth it on butt-jointed boxes with an applied back or no back.';

const labelOf = <T extends string>(opts: { value: T; label: string }[], v: T) =>
  opts.find((o) => o.value === v)?.label ?? v;

/** One plain line describing a set of joinery, for hints. */
export function describeJoinery(spec: ConstructionSpec): string {
  const carcass =
    spec.carcassJoinery === 'dado'
      ? `deck and top in ${formatFrac(spec.carcassDadoDepth)}" dados`
      : 'butt-jointed deck and top';
  const back =
    spec.backStyle === 'none'
      ? 'no back'
      : spec.backStyle === 'applied'
        ? 'applied back'
        : `${spec.backStyle} back`;
  const top = spec.baseTopStyle === 'stretchers' ? 'stretchers on bases' : 'full tops on bases';
  const blocks = spec.cornerBlocks ? `, squaring blocks on bases from a ${formatFrac(spec.cornerBlockSize)}" rip` : '';
  return `${carcass}, ${back}, ${top}${blocks}`;
}

const NAMES: Record<JoineryKey, string> = {
  carcassJoinery: 'deck and top joinery',
  carcassDadoDepth: 'dado depth',
  backStyle: 'back style',
  backJoineryDepth: 'back joinery depth',
  baseTopStyle: 'base top',
  stretcherWidth: 'stretcher width',
  cornerBlocks: 'corner blocks',
  cornerBlockSize: 'block rip width',
  cornerBlockGap: 'block corner hole',
};

/** Which settings a cabinet's own joinery changes from the job's. */
export function joineryDifferences(own: ConstructionSpec, job: ConstructionSpec): string[] {
  return (Object.keys(NAMES) as JoineryKey[])
    .filter((k) => own[k] !== job[k])
    .map((k) => NAMES[k]);
}

export { labelOf };
