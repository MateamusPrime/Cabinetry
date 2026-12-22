import type { Cabinet, Project } from '../domain/types';
import { CABINET_PRESETS } from '../domain/defaults';
import { cabinetNeighbours, type Neighbour } from '../domain/runEdits';
import { formatFrac } from '../domain/units';
import { findPreset, presetIsUpper, useProject, type AddPlacement } from '../store/useProject';
import { libraryKey } from '../domain/cabinetLibrary';
import { useMyCabinets } from './MyCabinets';
import { Toggle } from './Inputs';

/**
 * Whether a preset can go where the placement points. Inserting or replacing
 * keeps to the selected cabinet's own run, so a wall cabinet can't be dropped
 * into the base run or the other way round.
 */
export function presetFitsPlacement(
  presetKey: string,
  placement: AddPlacement,
  selected: Cabinet | null,
): boolean {
  if (placement === 'end' || !selected) return true;
  const preset = findPreset(presetKey);
  if (!preset) return false;
  // A wall filler is its own type and lands in the base run, so it is no
  // use for a wall run.
  if (selected.type === 'wall' && preset.type !== 'wall') return false;
  // And a wall-height filler has no place in a base run.
  if (presetKey === 'filler-wall') return false;
  return presetIsUpper(presetKey) === (selected.type === 'wall');
}

/** "End of run / Before / After / Replace" above the Add a Cabinet list. */
export function AddPlacementPicker() {
  const placement = useProject((s) => s.addPlacement);
  const setPlacement = useProject((s) => s.setAddPlacement);
  const keepWidth = useProject((s) => s.replaceKeepsWidth);
  const setKeepWidth = useProject((s) => s.setReplaceKeepsWidth);
  const selected = useProject((s) => s.project.cabinets.find((c) => c.id === s.selectedCabinetId) ?? null);

  if (!selected) return null;
  const onWall = !!selected.wallId;
  const options: { value: AddPlacement; label: string; disabled?: boolean }[] = [
    { value: 'end', label: 'End of run' },
    { value: 'before', label: 'Before', disabled: !onWall },
    { value: 'after', label: 'After', disabled: !onWall },
    { value: 'replace', label: 'Replace' },
  ];
  const effective = !onWall && (placement === 'before' || placement === 'after') ? 'end' : placement;
  const run = selected.type === 'wall' ? 'wall run' : 'base run';

  return (
    <div style={{ marginBottom: 8 }}>
      <div className="field-hint" style={{ marginBottom: 4 }}>
        Where it goes
      </div>
      <div className="segmented full" role="group" aria-label="Where the new cabinet goes">
        {options.map((o) => (
          <button
            key={o.value}
            aria-pressed={effective === o.value}
            disabled={o.disabled}
            onClick={() => setPlacement(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="field-hint" style={{ marginTop: 4 }}>
        {effective === 'end' && 'At the end of the active wall’s run.'}
        {effective === 'before' && (
          <>
            Right before <strong>{selected.name}</strong>. The rest of the {run} shifts along to make room.
          </>
        )}
        {effective === 'after' && (
          <>
            Right after <strong>{selected.name}</strong>. The rest of the {run} shifts along to make room.
          </>
        )}
        {effective === 'replace' && (
          <>
            In place of <strong>{selected.name}</strong>, keeping its spot, materials and finished ends.
          </>
        )}
      </div>
      {effective === 'replace' && (
        <Toggle
          label={`Keep its ${formatFrac(selected.width)}" width`}
          checked={keepWidth}
          onChange={setKeepWidth}
        />
      )}
    </div>
  );
}

function neighbourLabel(n: Neighbour, side: 'left' | 'right'): string {
  if (n.kind !== 'wall') return n.name ?? 'the next unit';
  return side === 'left' ? 'the start of the wall' : 'the end of the wall';
}

/**
 * Run tools for the selected cabinet: stretch to the next or previous unit,
 * and quick ways into inserting or replacing.
 */
export function CabinetRunTools({ cabinet, project }: { cabinet: Cabinet; project: Project }) {
  const stretch = useProject((s) => s.stretchToNeighbour);
  const placement = useProject((s) => s.addPlacement);
  const setPlacement = useProject((s) => s.setAddPlacement);
  const notice = useProject((s) => (s.runNotice?.cabinetId === cabinet.id ? s.runNotice : null));
  const dismiss = useProject((s) => s.dismissRunNotice);
  const undo = useProject((s) => s.undo);
  const addAtPlacement = useProject((s) => s.addAtPlacement);
  const keepWidth = useProject((s) => s.replaceKeepsWidth);
  const setKeepWidth = useProject((s) => s.setReplaceKeepsWidth);
  const mine = useMyCabinets();

  const n = cabinetNeighbours(project, cabinet.id);
  const nextGap = n ? Math.floor(n.next.gap * 16 + 1e-6) / 16 : 0;
  const prevGap = n ? Math.floor(n.previous.gap * 16 + 1e-6) / 16 : 0;
  const prevBlocked = !!cabinet.overAppliance;

  return (
    <div>
      <div className="section-title">In the run</div>

      {notice && (
        <div className="alert warn" style={{ fontSize: 11 }}>
          <strong>This change doesn’t fit</strong>
          <ul>
            {notice.messages.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
            <button className="sm" onClick={() => { undo(); dismiss(); }}>
              Undo it
            </button>
            <button className="sm ghost" onClick={dismiss}>
              Keep it
            </button>
          </div>
        </div>
      )}

      {n ? (
        <>
          <table style={{ fontSize: 11, marginBottom: 6 }}>
            <tbody>
              <tr>
                <td style={{ padding: '1px 0', border: 'none' }} className="dim-text">
                  Gap to {neighbourLabel(n.previous, 'left')} (left)
                </td>
                <td className="num" style={{ padding: '1px 0', border: 'none' }}>
                  {formatFrac(n.previous.gap)}"
                </td>
              </tr>
              <tr>
                <td style={{ padding: '1px 0', border: 'none' }} className="dim-text">
                  Gap to {neighbourLabel(n.next, 'right')} (right)
                </td>
                <td
                  className="num"
                  style={{ padding: '1px 0', border: 'none', color: nextGap > 0 ? 'var(--accent-2)' : undefined }}
                >
                  {formatFrac(n.next.gap)}"
                </td>
              </tr>
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
            <button
              className="sm"
              disabled={prevGap < 1 / 16 || prevBlocked}
              onClick={() => stretch(cabinet.id, 'previous')}
              title={
                prevBlocked
                  ? 'This cabinet lines up with the appliance under it, so it can only grow to the right'
                  : `Widen this cabinet to the left by ${formatFrac(prevGap)}" to meet ${neighbourLabel(n.previous, 'left')}`
              }
            >
              ← Stretch to previous{prevGap >= 1 / 16 ? ` (+${formatFrac(prevGap)}")` : ''}
            </button>
            <button
              className="sm"
              disabled={nextGap < 1 / 16}
              onClick={() => stretch(cabinet.id, 'next')}
              title={`Widen this cabinet to the right by ${formatFrac(nextGap)}" to meet ${neighbourLabel(n.next, 'right')}`}
            >
              Stretch to next{nextGap >= 1 / 16 ? ` (+${formatFrac(nextGap)}")` : ''} →
            </button>
          </div>
        </>
      ) : (
        <div className="field-hint" style={{ marginBottom: 6 }}>
          Free-standing, so it has no run to stretch along.
        </div>
      )}

      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {(
          [
            ['before', 'Insert before', !cabinet.wallId],
            ['after', 'Insert after', !cabinet.wallId],
            ['replace', 'Replace', false],
          ] as const
        ).map(([value, label, disabled]) => (
          <button
            key={value}
            className="sm"
            aria-pressed={placement === value}
            disabled={disabled}
            onClick={() => setPlacement(placement === value ? 'end' : value)}
          >
            {label}
          </button>
        ))}
      </div>
      {(placement === 'before' || placement === 'after' || placement === 'replace') && (
        <div style={{ marginTop: 6 }}>
          <select
            aria-label={placement === 'replace' ? 'Replace with' : `Insert ${placement}`}
            value=""
            onChange={(e) => {
              if (e.target.value) addAtPlacement(e.target.value);
              e.target.value = '';
            }}
          >
            <option value="">
              {placement === 'replace' ? 'Replace it with…' : `Choose a cabinet to insert ${placement}…`}
            </option>
            {mine.some((m) => presetFitsPlacement(libraryKey(m.id), placement, cabinet)) && (
              <optgroup label="My cabinets">
                {mine
                  .filter((m) => presetFitsPlacement(libraryKey(m.id), placement, cabinet))
                  .map((m) => (
                    <option key={m.id} value={libraryKey(m.id)}>
                      {m.name}
                    </option>
                  ))}
              </optgroup>
            )}
            <optgroup label="Library">
              {CABINET_PRESETS.filter((p) => presetFitsPlacement(p.key, placement, cabinet)).map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          </select>
          {placement === 'replace' && (
            <Toggle label={`Keep its ${formatFrac(cabinet.width)}" width`} checked={keepWidth} onChange={setKeepWidth} />
          )}
          <div className="field-hint" style={{ marginTop: 4 }}>
            {placement === 'replace'
              ? 'Keeps its spot, materials and finished ends. The Add a Cabinet list on the left works too.'
              : 'The rest of the run shifts along to make room. The Add a Cabinet list on the left works too.'}
          </div>
        </div>
      )}
    </div>
  );
}
