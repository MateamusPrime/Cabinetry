import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useProject } from '../store/useProject';
import { generateProjectParts } from '../domain/partsGenerator';
import { buildTakeoff, placementOutline, type NestedSheet, type Placement } from '../domain/nesting';
import { diagramTone, isSheet } from '../domain/materials';
import { formatFrac, money } from '../domain/units';
import { sheetDxfName, sheetToDxf, fileSlug } from '../domain/dxf';
import { makeZip } from '../domain/zip';
import { chooseLayout, dimSize, textWidth, WORD_GAP_EM } from './sheetLabels';

function download(filename: string, content: BlobPart, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Parts are drawn in the colour of the sheet they are cut from, so maple ply
 * reads as maple and a birch drawer-box sheet reads as birch. One cabinet at
 * a time can be picked out in the drawing's selection green across every
 * sheet; that is how you find where a cabinet's parts landed.
 */
/** The cabinet a placed piece belongs to. Placements are `<part id>#<copy>`. */
function cabinetIdOf(cabinetOf: Map<string, string>, partId: string): string | undefined {
  const hash = partId.lastIndexOf('#');
  return cabinetOf.get(hash >= 0 ? partId.slice(0, hash) : partId);
}

/** Width the diagram would get on a printed page, in CSS pixels. */
const PRINT_WIDTH_PX = 680;
/** Until the card has been measured (and in tests), assume this width. */
const DEFAULT_WIDTH_PX = 900;

/**
 * Width of the element in CSS pixels, kept current as the window resizes,
 * and narrowed to a page's width while the browser lays out a print.
 */
function useDrawingWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH_PX);
  const [printing, setPrinting] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth(Math.round(w));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  return { ref, width: printing ? Math.min(width, PRINT_WIDTH_PX) : width };
}

/** Size of the sheet dimensions and the grain note, in px. */
const DIM_PX = 11;

/** Margins around the sheet for its dimensions and the grain arrow, in px. */
const MARGIN = { top: 26, right: 6, bottom: 28, left: 30 };

/** Length × width as the part is cut, with ↻ when it is turned on the sheet. */
function partSize(p: Placement): string {
  const len = p.rotated ? p.h : p.w;
  const wid = p.rotated ? p.w : p.h;
  return `${formatFrac(len)} × ${formatFrac(wid)}${p.rotated ? ' ↻' : ''}`;
}

interface Numbered {
  n: number;
  p: Placement;
}

function SheetDiagram({
  sheet,
  tone,
  cabinetOf,
  highlight,
  onPick,
}: {
  sheet: NestedSheet;
  tone: string;
  cabinetOf: Map<string, string>;
  highlight: string | null;
  onPick: (cabinetId: string | null) => void;
}) {
  const { ref, width } = useDrawingWidth();

  // Sheet x runs along the length (grain), y across the width. The drawing
  // stays in inches; anything meant to be read (text, strokes, margins) is
  // set in screen pixels and converted, so it reads the same at any width.
  const W = sheet.sheetLength;
  const H = sheet.sheetWidth;
  const s = Math.max(1, (width - MARGIN.left - MARGIN.right) / W); // px per inch
  const u = (px: number) => px / s;

  const vx = -u(MARGIN.left);
  const vy = -u(MARGIN.top);
  const vw = W + u(MARGIN.left + MARGIN.right);
  const vh = H + u(MARGIN.top + MARGIN.bottom);

  const labelled = sheet.placements.map((p) => {
    const size = partSize(p);
    return { p, size, layout: chooseLayout(p.name, size, p.w * s, p.h * s) };
  });
  const numbered: Numbered[] = [];
  for (const l of labelled) if (l.layout.kind === 'number') numbered.push({ n: numbered.length + 1, p: l.p });
  const numberOf = new Map(numbered.map((x) => [x.p.partId, x.n]));

  // Cabinets with parts on this sheet, in the order they first appear.
  const cabinetsHere: { id: string; name: string; count: number }[] = [];
  for (const p of sheet.placements) {
    const id = cabinetIdOf(cabinetOf, p.partId) ?? p.cabinetName;
    const seen = cabinetsHere.find((c) => c.id === id);
    if (seen) seen.count += 1;
    else cabinetsHere.push({ id, name: p.cabinetName, count: 1 });
  }

  const line = { vectorEffect: 'non-scaling-stroke' as const };
  const tick = u(5);
  const dimY = -u(13);
  const dimX = -u(16);
  const grainY = H + u(16);
  const lenLabel = `${formatFrac(W)}"`;
  const widLabel = `${formatFrac(H)}"`;
  const lenGap = u(textWidth(lenLabel, DIM_PX) / 2 + 6);
  const widGap = u(textWidth(widLabel, DIM_PX) / 2 + 6);

  return (
    <div ref={ref} className="sheet-drawing">
      <svg
        className="sheet-svg"
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Sheet ${sheet.index + 1}, ${W}" by ${H}", ${sheet.placements.length} parts`}
      >
        <rect
          className="sheet-board"
          x={0}
          y={0}
          width={W}
          height={H}
          strokeWidth={1}
          style={line}
        />
        {sheet.trim > 0 && (
          <rect
            className="sheet-trim"
            x={sheet.trim}
            y={sheet.trim}
            width={sheet.usableLength}
            height={sheet.usableWidth}
            fill="none"
            strokeWidth={1}
            strokeDasharray="3 3"
            style={line}
          />
        )}

        {labelled.map(({ p, size, layout }) => {
          const x = sheet.trim + p.x;
          const y = sheet.trim + p.y;
          const cx = x + p.w / 2;
          const cy = y + p.h / 2;
          const rotate = layout.vertical ? `rotate(-90 ${cx} ${cy})` : undefined;
          const nameSize = u(layout.size);
          const dSize = u(dimSize(layout.size));
          const stackTop = cy - (nameSize + u(2) + dSize) / 2;
          return (
            <g
              key={p.partId}
              className={`sheet-part${highlight && cabinetIdOf(cabinetOf, p.partId) === highlight ? ' picked' : ''}`}
            >
              <title>
                {p.cabinetName} · {p.name} · {size.replace(' ↻', '')}
                {p.rotated ? ' (turned across the sheet)' : ''}
              </title>
              {(() => {
                const outline = placementOutline(p);
                if (!outline) return <rect x={x} y={y} width={p.w} height={p.h} fill={tone} strokeWidth={1} style={line} />;
                // Notched parts show their real outline, offset like the rectangle.
                const pts = outline.map(([px, py]) => `${px + x - p.x},${py + y - p.y}`).join(' ');
                return <polygon points={pts} fill={tone} strokeWidth={1} style={line} />;
              })()}
              {layout.kind === 'stack' && (
                <g transform={rotate}>
                  <text className="part-name" x={cx} y={stackTop + nameSize / 2} fontSize={nameSize} textAnchor="middle" dominantBaseline="central">
                    {p.name}
                  </text>
                  <text className="part-size" x={cx} y={stackTop + nameSize + u(2) + dSize / 2} fontSize={dSize} textAnchor="middle" dominantBaseline="central">
                    {size}
                  </text>
                </g>
              )}
              {layout.kind === 'line' && (
                <text x={cx} y={cy} fontSize={nameSize} textAnchor="middle" dominantBaseline="central" transform={rotate}>
                  <tspan className="part-name">{p.name}</tspan>
                  <tspan className="part-size" fontSize={dSize} dx={nameSize * WORD_GAP_EM}>
                    {size}
                  </tspan>
                </text>
              )}
              {layout.kind === 'number' && (
                <text className="part-name" x={cx} y={cy} fontSize={nameSize} textAnchor="middle" dominantBaseline="central">
                  {numberOf.get(p.partId)}
                </text>
              )}
            </g>
          );
        })}

        {/* Overall sheet size, as dimension lines along the top and left,
            broken around their figures. */}
        <g className="sheet-dim">
          <line x1={0} y1={dimY} x2={W / 2 - lenGap} y2={dimY} style={line} />
          <line x1={W / 2 + lenGap} y1={dimY} x2={W} y2={dimY} style={line} />
          <line x1={0} y1={dimY - tick / 2} x2={0} y2={dimY + tick / 2} style={line} />
          <line x1={W} y1={dimY - tick / 2} x2={W} y2={dimY + tick / 2} style={line} />
          <text x={W / 2} y={dimY} fontSize={u(DIM_PX)} textAnchor="middle" dominantBaseline="central">
            {lenLabel}
          </text>
          <line x1={dimX} y1={0} x2={dimX} y2={H / 2 - widGap} style={line} />
          <line x1={dimX} y1={H / 2 + widGap} x2={dimX} y2={H} style={line} />
          <line x1={dimX - tick / 2} y1={0} x2={dimX + tick / 2} y2={0} style={line} />
          <line x1={dimX - tick / 2} y1={H} x2={dimX + tick / 2} y2={H} style={line} />
          <text
            x={dimX}
            y={H / 2}
            fontSize={u(DIM_PX)}
            textAnchor="middle"
            dominantBaseline="central"
            transform={`rotate(-90 ${dimX} ${H / 2})`}
          >
            {widLabel}
          </text>
        </g>

        {/* Grain runs along the sheet's length. */}
        <g className="sheet-grain">
          <text x={0} y={grainY} fontSize={u(DIM_PX)} dominantBaseline="central">
            Grain
          </text>
          <line x1={u(38)} y1={grainY} x2={u(84)} y2={grainY} style={line} />
          <path d={`M ${u(84)} ${grainY} l ${-u(6)} ${-u(3.5)} l 0 ${u(7)} z`} />
        </g>
      </svg>

      <div className="sheet-key">
        <span className="sheet-key-label">On this sheet:</span>
        {cabinetsHere.map((c) => (
          <button
            key={c.id}
            className={`sheet-key-cab${highlight === c.id ? ' picked' : ''}`}
            aria-pressed={highlight === c.id}
            title={highlight === c.id ? 'Stop showing this cabinet' : 'Show this cabinet on every sheet'}
            onClick={() => onPick(highlight === c.id ? null : c.id)}
          >
            {c.name} <span className="sheet-key-count">{c.count}</span>
          </button>
        ))}
        {labelled.some((l) => l.p.rotated) && <span className="sheet-key-note">↻ turned across the sheet</span>}
      </div>

      {numbered.length > 0 && (
        <ol className="sheet-legend">
          {numbered.map(({ n, p }) => (
            <li key={p.partId}>
              <b>{n}</b> {p.name} <span>{p.cabinetName}</span> <span className="mono">{partSize(p)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function NestingView() {
  const project = useProject((s) => s.project);
  const selectedId = useProject((s) => s.selectedCabinetId);
  const select = useProject((s) => s.select);

  const { takeoff, sheetCosts, tones, cabinetOf } = useMemo(() => {
    const { parts } = generateProjectParts(project);
    const cabById = new Map(project.cabinets.map((c) => [c.id, c]));
    const t = buildTakeoff(
      parts,
      project.materials,
      project.defaults.kerf,
      project.defaults.sheetTrim,
      project.pricing.lumberWasteFactor,
      (part) => {
        const anyBanded = part.banded.front || part.banded.back || part.banded.left || part.banded.right;
        if (!anyBanded) return undefined;
        const mat = project.materials.find((m) => m.id === part.materialId);
        if (!isSheet(mat)) return undefined;
        return cabById.get(part.cabinetId)?.edgebandId ?? project.defaultEdgebandId;
      },
    );
    const costs = new Map<string, number>();
    for (const r of t.sheetResults) {
      const mat = project.materials.find((m) => m.id === r.materialId);
      if (isSheet(mat)) costs.set(r.materialId, mat.costPerSheet);
    }
    const tones = new Map<string, string>();
    for (const m of project.materials) if (isSheet(m)) tones.set(m.id, diagramTone(m.species));
    const cabinetOf = new Map(parts.map((p) => [p.id, p.cabinetId]));
    return { takeoff: t, sheetCosts: costs, tones, cabinetOf };
  }, [project]);

  if (takeoff.sheetResults.length === 0 && takeoff.lumberPlans.length === 0) {
    return (
      <div className="empty">
        <h3>Nothing to nest</h3>
        <p>Add cabinets and the optimizer will lay out your sheets.</p>
      </div>
    );
  }

  const totalSheets = takeoff.sheetResults.reduce((a, r) => a + r.sheets.length, 0);

  // The cabinet picked out on the sheets is the one selected in the design,
  // so choosing a cabinet there and switching here shows where it was cut.
  const highlight = selectedId && project.cabinets.some((c) => c.id === selectedId) ? selectedId : null;
  const highlightName = project.cabinets.find((c) => c.id === highlight)?.name;
  const sheetsWithHighlight = highlight
    ? takeoff.sheetResults.flatMap((r) => r.sheets).filter((s) => s.placements.some((p) => cabinetIdOf(cabinetOf, p.partId) === highlight)).length
    : 0;

  const sheetDxf = (materialName: string, sheet: NestedSheet) =>
    sheetToDxf(sheet, { jobName: project.name, materialName });

  const exportSheet = (materialName: string, sheet: NestedSheet) =>
    download(sheetDxfName(project.name, materialName, sheet.index), sheetDxf(materialName, sheet), 'application/dxf');

  const exportAll = () => {
    const entries = takeoff.sheetResults.flatMap((res) =>
      res.sheets.map((s) => ({ name: sheetDxfName(project.name, res.materialName, s.index), data: sheetDxf(res.materialName, s) })),
    );
    download(`${fileSlug(project.name)}-sheets-dxf.zip`, makeZip(entries), 'application/zip');
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Cut diagrams</h2>
          <div className="field-hint">
            {totalSheets} sheets · guillotine layout, every cut runs edge to edge · kerf {formatFrac(project.defaults.kerf, 32)}"
          </div>
        </div>
        <div className="page-tools">
          <label className="sheet-pick">
            Show parts of
            <select value={highlight ?? ''} onChange={(e) => select(e.target.value || null)}>
              <option value="">No cabinet</option>
              {project.cabinets
                .filter((c) => !c.excluded)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          {totalSheets > 0 && (
            <button className="sm" onClick={exportAll} title="Every sheet as a DXF file, in one zip, for a CNC router or panel saw">
              Export DXF (.zip)
            </button>
          )}
          <button className="sm" onClick={() => window.print()}>Print</button>
        </div>
      </div>

      {highlight && (
        <div className="sheet-pick-note">
          {highlightName} has parts on {sheetsWithHighlight} sheet{sheetsWithHighlight === 1 ? '' : 's'}, shown in green.
        </div>
      )}

      {takeoff.sheetResults.map((res) => {
        const unitCost = sheetCosts.get(res.materialId) ?? 0;
        const anyUnplaced = res.unplaced.length > 0;
        return (
          <div key={res.materialId} style={{ marginBottom: 26 }}>
            <div className="between" style={{ marginBottom: 8 }}>
              <h3>{res.materialName}</h3>
              <span className="field-hint">
                {res.sheets.length} sheet{res.sheets.length === 1 ? '' : 's'} · {(res.averageYield * 100).toFixed(0)}% average yield ·{' '}
                {money(res.sheets.length * unitCost)}
              </span>
            </div>

            {anyUnplaced && (
              <div className="alert bad">
                <strong>{res.unplaced.length} part{res.unplaced.length === 1 ? '' : 's'} will not fit on a sheet</strong>
                <ul>
                  {res.unplaced.slice(0, 6).map((u, i) => (
                    <li key={i}>
                      {u.cabinetName} — {u.name} ({formatFrac(u.h)}" × {formatFrac(u.w)}"): {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="sheet-grid">
              {res.sheets.map((s) => (
                <div className="sheet-card" key={s.index}>
                  <div className="between" style={{ marginBottom: 7 }}>
                    <strong>Sheet {s.index + 1}</strong>
                    <span className="field-hint">
                      {formatFrac(s.sheetLength)}" × {formatFrac(s.sheetWidth)}" · {s.placements.length} parts ·{' '}
                      {(s.yield * 100).toFixed(0)}% used ·{' '}
                      {(((1 - s.yield) * s.sheetWidth * s.sheetLength) / 144).toFixed(1)} sq ft offcut
                    </span>
                    <button
                      className="sm"
                      onClick={() => exportSheet(res.materialName, s)}
                      title="This sheet as a DXF file for a CNC router or panel saw"
                      aria-label={`Download sheet ${s.index + 1} of ${res.materialName} as DXF`}
                    >
                      DXF
                    </button>
                  </div>
                  <SheetDiagram
                    sheet={s}
                    tone={tones.get(res.materialId) ?? diagramTone('')}
                    cabinetOf={cabinetOf}
                    highlight={highlight}
                    onPick={select}
                  />
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {takeoff.lumberPlans.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3 style={{ marginBottom: 8 }}>Solid Lumber</h3>
          <div className="field-hint" style={{ marginBottom: 10 }}>
            Hardwood comes in random widths and lengths, so this is a board-foot buy plus a rough-cut list rather than a nested diagram.
          </div>
          {takeoff.lumberPlans.map((plan) => (
            <div className="card" key={plan.materialId}>
              <div className="between" style={{ marginBottom: 8 }}>
                <h3>{plan.materialName}</h3>
                <span className="field-hint">
                  {plan.netBoardFeet.toFixed(1)} bd ft net → buy {plan.grossBoardFeet.toFixed(1)} bd ft (+{(plan.wasteFactor * 100).toFixed(0)}%)
                </span>
              </div>
              <div className="scroll-x">
                <table>
                  <thead>
                    <tr>
                      <th>Part</th>
                      <th>Cabinet</th>
                      <th className="num">Qty</th>
                      <th className="num">Length</th>
                      <th className="num">Width</th>
                      <th className="num">Bd ft</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.rows.map((r, i) => (
                      <tr key={i}>
                        <td>{r.name}</td>
                        <td className="dim-text">{r.cabinetName}</td>
                        <td className="num">{r.qty}</td>
                        <td className="num">{formatFrac(r.length)}</td>
                        <td className="num">{formatFrac(r.width)}</td>
                        <td className="num">{r.boardFeet.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
