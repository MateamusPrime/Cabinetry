import type { Cabinet, CustomPart, CustomPartKind, MaterialSlot, Project } from '../../domain/types';
import {
  drawerBoxSize,
  fitDivider,
  notchNote,
  PART_KIND_ORDER,
  PART_KINDS,
  partAxes,
  partMaterialId,
  partNotches,
  partStockThickness,
  SLOT_LABEL,
  withThickness,
} from '../../domain/customDesign';
import { specFor } from '../../domain/partsGenerator';
import { formatFrac } from '../../domain/units';
import { DimInput, Field, Select, Toggle } from '../Inputs';

const AXIS_WORD = { x: 'side to side', y: 'up and down', z: 'front to back' } as const;

/** Everything about the picked part, as numbers and choices. */
export function PartInspector({
  cabinet,
  project,
  part,
  parts = cabinet.design?.parts ?? [],
  onChange,
}: {
  cabinet: Cabinet;
  project: Project;
  part: CustomPart;
  /** Every part of the design, for what this one meets. */
  parts?: CustomPart[];
  onChange: (patch: Partial<CustomPart>) => void;
}) {
  const spec = specFor(cabinet, project.defaults);
  const stock = partStockThickness(cabinet, part, project, spec);
  const { thick } = partAxes(part);
  const drawn = thick === 'x' ? part.w : thick === 'y' ? part.h : part.d;
  const stockOptions = project.materials
    .filter((m) => m.kind === 'sheet' || m.kind === 'lumber')
    .map((m) => ({ value: m.id, label: m.name }));

  const setThicknessToStock = () => {
    const next = withThickness(part, stock, cabinet);
    onChange({ x: next.x, y: next.y, z: next.z, w: next.w, h: next.h, d: next.d });
  };
  /**
   * A new material redraws the part at that material's thickness, so it never
   * reads as mismatched. A part that was already off keeps its size.
   */
  const changeMaterial = (patch: Partial<CustomPart>) => {
    if (part.kind === 'block' || Math.abs(drawn - stock) > 1 / 32) return onChange(patch);
    const moved = { ...part, ...patch };
    const next = withThickness(moved, partStockThickness(cabinet, moved, project, spec), cabinet);
    onChange({ ...patch, x: next.x, y: next.y, z: next.z, w: next.w, h: next.h, d: next.d });
  };

  return (
    <div className="stack">
      <Field label="Name">
        <input value={part.name} onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
      <Field label="What it is" hint="Sets where it lands on the cut list and what the estimate counts it as.">
        <Select<CustomPartKind>
          value={part.kind}
          onChange={(v) => onChange({ kind: v })}
          options={PART_KIND_ORDER.map((k) => ({ value: k, label: PART_KINDS[k].label }))}
        />
      </Field>

      <div className="field-hint" style={{ marginBottom: -4 }}>
        Position from the cabinet's left, bottom and back
      </div>
      <div className="row">
        <Field label="Left">
          <DimInput value={part.x} onChange={(n) => onChange({ x: n })} />
        </Field>
        <Field label="Up">
          <DimInput value={part.y} onChange={(n) => onChange({ y: n })} />
        </Field>
        <Field label="Back">
          <DimInput value={part.z} onChange={(n) => onChange({ z: n })} />
        </Field>
      </div>
      <div className="row">
        <Field label="Width">
          <DimInput value={part.w} onChange={(n) => n > 0 && onChange({ w: n })} />
        </Field>
        <Field label="Height">
          <DimInput value={part.h} onChange={(n) => n > 0 && onChange({ h: n })} />
        </Field>
        <Field label="Depth">
          <DimInput value={part.d} onChange={(n) => n > 0 && onChange({ d: n })} />
        </Field>
      </div>

      <Field label="Cut from">
        <Select<MaterialSlot | string>
          value={part.materialId && project.materials.some((m) => m.id === part.materialId) ? part.materialId : `slot:${part.slot}`}
          onChange={(v) => {
            if (v.startsWith('slot:')) changeMaterial({ slot: v.slice(5) as MaterialSlot, materialId: undefined });
            else changeMaterial({ materialId: v });
          }}
          options={[
            ...(Object.keys(SLOT_LABEL) as MaterialSlot[]).map((s) => ({
              value: `slot:${s}`,
              label: `${SLOT_LABEL[s]} (${project.materials.find((m) => m.id === partMaterialId(cabinet, { ...part, slot: s, materialId: undefined }, project))?.name ?? 'none'})`,
            })),
            ...stockOptions,
          ]}
        />
      </Field>
      {Math.abs(drawn - stock) > 1 / 32 && part.kind !== 'block' && (
        <div className="alert warn">
          Drawn {formatFrac(drawn)}" thick, but the stock is {formatFrac(stock)}".{' '}
          <button className="sm" onClick={setThicknessToStock}>
            Make it {formatFrac(stock)}"
          </button>
        </div>
      )}

      <div className="row">
        <Field label="Grain runs">
          <Select<CustomPart['grain']>
            value={part.grain}
            onChange={(v) => onChange({ grain: v })}
            options={[
              { value: 'y', label: 'Up and down' },
              { value: 'x', label: 'Side to side' },
              { value: 'z', label: 'Front to back' },
              { value: 'none', label: 'No grain (can turn)' },
            ]}
          />
        </Field>
        <Field label="Edgebanding">
          <Select<CustomPart['edges']>
            value={part.edges}
            onChange={(v) => onChange({ edges: v })}
            options={[
              { value: 'none', label: 'None' },
              { value: 'front', label: 'Front edge' },
              { value: 'all', label: 'All edges' },
            ]}
          />
        </Field>
      </div>
      {part.grain !== 'none' && part.grain === thick && (
        <div className="field-hint">
          The grain is set to run through the thickness ({AXIS_WORD[thick]}), so the cut list runs it along the longer
          side instead.
        </div>
      )}

      {part.kind === 'divider' &&
        (() => {
          const notches = partNotches(part, parts);
          const fit = fitDivider(part, parts);
          const fits = fit.y === part.y && fit.h === part.h && fit.z === part.z && fit.d === part.d;
          return (
            <>
              {notches.length > 0 ? (
                <ul className="field-hint" style={{ margin: 0, paddingLeft: 18 }}>
                  {notches.map((n) => (
                    <li key={n.forId}>{notchNote(n)}</li>
                  ))}
                </ul>
              ) : (
                <div className="field-hint">Where it runs through a stretcher at a corner, it is notched around it.</div>
              )}
              {!fits && (
                <button className="sm" onClick={() => onChange({ y: fit.y, h: fit.h, z: fit.z, d: fit.d })}>
                  Run it full height, back to front
                </button>
              )}
            </>
          );
        })()}
      {part.kind === 'door' && (
        <Field label="Hinged on">
          <Select<'left' | 'right'>
            value={part.hinge ?? 'left'}
            onChange={(v) => onChange({ hinge: v })}
            options={[
              { value: 'left', label: 'Left (pull on the right)' },
              { value: 'right', label: 'Right (pull on the left)' },
            ]}
          />
        </Field>
      )}
      {part.kind === 'shelf' && (
        <Toggle
          label="Adjustable on shelf pins"
          checked={!!part.adjustable}
          onChange={(b) => onChange({ adjustable: b })}
        />
      )}
      {part.kind === 'drawerFront' && (
        <>
          <Toggle
            label="Drawer box and slides behind it"
            checked={!!part.drawerBox}
            onChange={(b) => onChange({ drawerBox: b })}
          />
          {!part.drawerBox && <div className="field-hint">A fixed false front: no box, no slides.</div>}
          {part.drawerBox &&
            (() => {
              const box = drawerBoxSize(part, cabinet, spec);
              return (
                <>
                  <div className="row">
                    <Field label="Box width">
                      <DimInput value={box.width} onChange={(n) => onChange({ boxWidth: n })} />
                    </Field>
                    <Field label="Box height">
                      <DimInput value={box.height} onChange={(n) => onChange({ boxHeight: n })} />
                    </Field>
                    <Field label="Box depth">
                      <DimInput value={box.depth} onChange={(n) => onChange({ boxDepth: n })} />
                    </Field>
                  </div>
                  {(part.boxWidth !== undefined || part.boxHeight !== undefined || part.boxDepth !== undefined) ? (
                    <button
                      className="sm ghost"
                      onClick={() => onChange({ boxWidth: undefined, boxHeight: undefined, boxDepth: undefined })}
                    >
                      Size the box from the front again
                    </button>
                  ) : (
                    <div className="field-hint">
                      Sized from the front: {formatFrac(spec.drawerSlideClearance)}" slide room each side, and the cabinet
                      depth less {formatFrac(spec.drawerBoxDepthReduction)}".
                    </div>
                  )}
                </>
              );
            })()}
        </>
      )}

      <Field label="Shop note">
        <input value={part.notes ?? ''} placeholder="Shows on the cut list" onChange={(e) => onChange({ notes: e.target.value || undefined })} />
      </Field>
    </div>
  );
}
