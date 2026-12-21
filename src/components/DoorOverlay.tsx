import type { Construction, DoorMount } from '../domain/types';
import { formatFrac } from '../domain/units';
import { DimInput } from './Inputs';

const fr = (n: number) => `${formatFrac(n)}"`;

/**
 * Door mount choices, worded for the cabinet's style.
 *
 * On a face frame the overlay is a measurement — how far the door laps onto
 * the frame on each side — so the choice names the amount ("1/2" overlay")
 * rather than "full" or "half". The old half overlay (half the overlay amount)
 * stays listed only for a job that already uses it, so saved jobs keep their
 * doors.
 */
export function doorMountOptions(
  construction: Construction,
  overlay: number,
  current: DoorMount,
): { value: DoorMount; label: string }[] {
  if (construction === 'faceFrame') {
    const out: { value: DoorMount; label: string }[] = [
      { value: 'fullOverlay', label: `${fr(overlay)} overlay` },
      { value: 'inset', label: 'Inset' },
    ];
    if (current === 'halfOverlay') {
      out.splice(1, 0, { value: 'halfOverlay', label: `Half of that: ${fr(overlay / 2)} overlay` });
    }
    return out;
  }
  return [
    { value: 'fullOverlay', label: 'Full Overlay' },
    { value: 'halfOverlay', label: 'Half Overlay' },
    { value: 'inset', label: 'Inset' },
  ];
}

/** How far a face frame door laps onto the frame per side, in plain words. */
export function describeDoorMount(construction: Construction, mount: DoorMount, overlay: number): string {
  if (mount === 'inset') return 'inset';
  if (construction === 'faceFrame') return `${fr(mount === 'halfOverlay' ? overlay / 2 : overlay)} overlay`;
  return mount === 'halfOverlay' ? 'half overlay' : 'full overlay';
}

/** Common face frame overlays, as one-click picks. */
export const OVERLAY_PRESETS: { value: number; label: string }[] = [
  { value: 3 / 8, label: '3/8"' },
  { value: 1 / 2, label: '1/2"' },
  { value: 5 / 8, label: '5/8"' },
  { value: 3 / 4, label: '3/4"' },
  { value: 1, label: '1"' },
  { value: 1 + 1 / 4, label: '1 1/4" (full)' },
  { value: 1 + 3 / 8, label: '1 3/8"' },
];

/**
 * The face frame overlay: a typed amount with the common ones a click away.
 * Kept outside a <label> so the preset buttons don't fight the input.
 */
export function OverlayField({
  value,
  onChange,
  hint,
  action,
}: {
  value: number;
  onChange: (n: number) => void;
  hint?: string;
  action?: React.ReactNode;
}) {
  const near = (a: number, b: number) => Math.abs(a - b) < 1 / 64;
  return (
    <div data-testid="overlay-field" style={{ marginBottom: 10 }}>
      <label className="field" style={{ marginBottom: 6 }}>
        <span>Door overlay</span>
        <DimInput value={value} onChange={(n) => onChange(Math.max(0, n))} />
      </label>
      <div className="segmented" role="group" aria-label="Common overlays" style={{ flexWrap: 'wrap' }}>
        {OVERLAY_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            aria-pressed={near(value, p.value)}
            onClick={() => onChange(p.value)}
          >
            {p.label}
          </button>
        ))}
      </div>
      {hint && <div className="field-hint">{hint}</div>}
      {action}
    </div>
  );
}
