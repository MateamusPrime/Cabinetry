import { useMemo } from 'react';
import type { Project } from '../domain/types';
import { editEffects } from '../domain/editEffects';
import { formatFrac, money } from '../domain/units';

/**
 * Before and after for a size edit on the selected cabinet: the open space
 * left on its wall, the cabinets that slid along, its price and the job total.
 *
 * Sizes still apply as you type (and undo still works), so this card sits
 * under the fields once something has changed and offers to put the old
 * size back in one click.
 */
export function EditEffectCard({
  before,
  project,
  cabinetId,
  onPutBack,
  onDone,
}: {
  before: Project;
  project: Project;
  cabinetId: string;
  onPutBack: (sizes: { width: number; height: number; depth: number }) => void;
  onDone: () => void;
}) {
  const fx = useMemo(() => editEffects(before, project, cabinetId), [before, project, cabinetId]);
  if (!fx) return null;

  const was = before.cabinets.find((c) => c.id === cabinetId)!;
  const headline = fx.sizes.map((s) => `${s.label.toLowerCase()} ${formatFrac(s.to)}"`).join(', ');
  const shownMoves = fx.moved.slice(0, 3);
  const moreMoves = fx.moved.length - shownMoves.length;

  return (
    <div className="effect-card" role="status" aria-live="polite">
      <div className="effect-title">What changed with {headline}</div>
      <dl className="effect-rows">
        {fx.sizes.map((s) => (
          <Row key={s.label} label={s.label} from={`${formatFrac(s.from)}"`} to={`${formatFrac(s.to)}"`} />
        ))}
        {fx.open && (
          <Row
            label={`Open on ${fx.open.wallLabel}`}
            from={`${formatFrac(fx.open.from)}"`}
            to={`${formatFrac(fx.open.to)}"`}
          />
        )}
        {shownMoves.map((m) => (
          <Row
            key={m.id}
            label={`${m.name} moves ${m.by > 0 ? 'right' : 'left'}`}
            to={`${formatFrac(Math.abs(m.by))}"`}
          />
        ))}
        {moreMoves > 0 && <Row label={`${moreMoves} more cabinets move`} />}
        {fx.price && <Row label="This cabinet" from={money(fx.price.from)} to={money(fx.price.to)} />}
        {fx.total && Math.abs(fx.total.to - fx.total.from) >= 0.005 && (
          <Row label="Job total" from={money(fx.total.from)} to={money(fx.total.to)} />
        )}
      </dl>
      {fx.overBy !== undefined && (
        <div className="effect-warn">The run is now {formatFrac(fx.overBy)}" longer than the wall.</div>
      )}
      <div className="effect-actions">
        <button
          onClick={() => onPutBack({ width: was.width, height: was.height, depth: was.depth })}
        >
          Put back {formatFrac(was.width)}" × {formatFrac(was.height)}" × {formatFrac(was.depth)}"
        </button>
        <button className="ghost" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

function Row({ label, from, to }: { label: string; from?: string; to?: string }) {
  return (
    <div className="effect-row">
      <dt>{label}</dt>
      <dd>
        {from !== undefined && <span className="effect-from">{from}</span>}
        {from !== undefined && to !== undefined && <span aria-label="to"> → </span>}
        {to !== undefined && <span className="effect-to">{to}</span>}
      </dd>
    </div>
  );
}
