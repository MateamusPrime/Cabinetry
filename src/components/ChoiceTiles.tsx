import type { ReactNode } from 'react';
import type { BackStyle, CarcassJoinery, Construction, DoorMount, TopStyle } from '../domain/types';
import { formatFrac } from '../domain/units';

/**
 * A row of choices where each button carries a small drawing of what it does,
 * so the difference between, say, full overlay and inset is seen on the
 * button itself rather than read off a dropdown and then looked up.
 */
export interface Tile<T extends string> {
  value: T;
  label: string;
  note?: string;
  drawing: ReactNode;
}

export function ChoiceTiles<T extends string>({
  label,
  value,
  tiles,
  onChange,
}: {
  label: string;
  value: T;
  tiles: Tile<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="choice-tiles" role="group" aria-label={label}>
      {tiles.map((t) => (
        <button
          key={t.value}
          type="button"
          className="choice-tile"
          aria-pressed={t.value === value}
          onClick={() => onChange(t.value)}
        >
          <svg viewBox="0 0 120 56" aria-hidden="true" className="choice-drawing">
            {t.drawing}
          </svg>
          <span className="choice-label">{t.label}</span>
          {t.note && <span className="choice-note">{t.note}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- the drawings, seen from above or in section ---------- */

const Box = (p: { x: number; y: number; w: number; h: number }) => (
  <rect className="ct-wood" x={p.x} y={p.y} width={p.w} height={p.h} />
);
const Part = (p: { x: number; y: number; w: number; h: number; on?: boolean }) => (
  <rect className={p.on ? 'ct-part on' : 'ct-part'} x={p.x} y={p.y} width={p.w} height={p.h} />
);
const Wall = () => <rect className="ct-wall" x={8} y={4} width={104} height={3} />;

/** Plan view of a box's front corners and its door, front at the bottom. */
function StylePlan({ frame, door }: { frame: boolean; door: 'over' | 'half' | 'inset' }) {
  const sideH = frame ? 34 : 38;
  return (
    <>
      <Box x={22} y={8} w={76} h={5} />
      <Box x={22} y={13} w={7} h={sideH} />
      <Box x={91} y={13} w={7} h={sideH} />
      {frame && (
        <>
          <rect className="ct-frame" x={17} y={47} width={17} height={6} />
          <rect className="ct-frame" x={86} y={47} width={17} height={6} />
        </>
      )}
      {door === 'over' && <Part on x={frame ? 22 : 20} y={frame ? 53 : 51} w={frame ? 76 : 80} h={3} />}
      {door === 'half' && <Part on x={frame ? 26 : 25} y={frame ? 53 : 51} w={frame ? 68 : 70} h={3} />}
      {door === 'inset' && <Part on x={frame ? 35 : 30} y={frame ? 48 : 46} w={frame ? 50 : 60} h={3} />}
    </>
  );
}

export function styleTiles(
  overlay: number,
  current: { construction: Construction; doorMount: DoorMount },
): Tile<string>[] {
  const tiles: Tile<string>[] = [
    {
      value: 'frameless:fullOverlay',
      label: 'Frameless, full overlay',
      note: 'Door covers the box edge',
      drawing: <StylePlan frame={false} door="over" />,
    },
    {
      value: 'frameless:halfOverlay',
      label: 'Frameless, half overlay',
      note: 'Two doors share a partition',
      drawing: <StylePlan frame={false} door="half" />,
    },
    {
      value: 'frameless:inset',
      label: 'Frameless, inset',
      note: 'Door sits inside the box',
      drawing: <StylePlan frame={false} door="inset" />,
    },
    {
      value: 'faceFrame:fullOverlay',
      label: `Face frame, ${formatFrac(overlay)}" overlay`,
      note: `Door laps the frame ${formatFrac(overlay)}"`,
      drawing: <StylePlan frame door="over" />,
    },
    {
      value: 'faceFrame:inset',
      label: 'Face frame, inset',
      note: 'Door flush in the frame',
      drawing: <StylePlan frame door="inset" />,
    },
  ];
  // The old face frame half overlay stays only where a job already uses it.
  if (current.construction === 'faceFrame' && current.doorMount === 'halfOverlay') {
    tiles.splice(4, 0, {
      value: 'faceFrame:halfOverlay',
      label: `Face frame, ${formatFrac(overlay / 2)}" overlay`,
      note: 'Half the overlay amount',
      drawing: <StylePlan frame door="half" />,
    });
  }
  return tiles;
}

/** Section through a side and the back, wall at the top. */
function BackSection({ style }: { style: BackStyle }) {
  return (
    <>
      <Wall />
      <Box x={24} y={10} w={10} h={42} />
      {style === 'rabbeted' && <Part on x={29} y={10} w={70} h={5} />}
      {style === 'dadoed' && <Part on x={29} y={17} w={70} h={5} />}
      {style === 'applied' && (
        <>
          <Box x={24} y={15} w={10} h={37} />
          <Part on x={24} y={10} w={75} h={5} />
        </>
      )}
      {style === 'none' && <line className="ct-gap" x1={36} y1={12} x2={98} y2={12} />}
    </>
  );
}

export function backTiles(depth: number): Tile<BackStyle>[] {
  return [
    { value: 'rabbeted', label: 'Rabbeted', note: `${formatFrac(depth)}" rabbet in each side`, drawing: <BackSection style="rabbeted" /> },
    { value: 'dadoed', label: 'Dadoed', note: 'Sits in a groove', drawing: <BackSection style="dadoed" /> },
    { value: 'applied', label: 'Applied', note: 'Fastened to rear edges', drawing: <BackSection style="applied" /> },
    { value: 'none', label: 'No back', note: 'Open to the wall', drawing: <BackSection style="none" /> },
  ];
}

/** A side in section with the deck meeting it. */
function DeckSection({ joinery }: { joinery: CarcassJoinery }) {
  return (
    <>
      <Box x={28} y={6} w={11} h={46} />
      {joinery === 'butt' ? (
        <>
          <Part on x={39} y={24} w={60} h={10} />
          <line className="ct-screw" x1={16} y1={29} x2={50} y2={29} />
        </>
      ) : (
        <Part on x={34} y={24} w={65} h={10} />
      )}
    </>
  );
}

export function deckTiles(dadoDepth: number): Tile<CarcassJoinery>[] {
  return [
    { value: 'butt', label: 'Butt and screw', note: 'Cut to the inside width', drawing: <DeckSection joinery="butt" /> },
    {
      value: 'dado',
      label: 'Dado',
      note: `Housed ${formatFrac(dadoDepth)}" deep`,
      drawing: <DeckSection joinery="dado" />,
    },
  ];
}

/** A base cabinet's top seen from above, front at the bottom. */
function TopPlan({ style }: { style: TopStyle }) {
  return (
    <>
      <Box x={14} y={6} w={8} h={46} />
      <Box x={98} y={6} w={8} h={46} />
      {style === 'stretchers' ? (
        <>
          <Part on x={22} y={6} w={76} h={4} />
          <Part on x={22} y={40} w={76} h={12} />
        </>
      ) : (
        <Part on x={22} y={6} w={76} h={46} />
      )}
    </>
  );
}

export function baseTopTiles(stretcherWidth: number): Tile<TopStyle>[] {
  return [
    {
      value: 'stretchers',
      label: 'Front and rear stretchers',
      note: `${formatFrac(stretcherWidth)}" rails, counter screws through`,
      drawing: <TopPlan style="stretchers" />,
    },
    { value: 'full', label: 'Full top panel', note: 'One sheet across the box', drawing: <TopPlan style="full" /> },
  ];
}
