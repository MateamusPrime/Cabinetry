import { placementOutline, type NestedSheet } from './nesting';
import { formatFrac } from './units';

/**
 * DXF export of nested sheet layouts, for a CNC router or panel saw.
 *
 * Written as DXF R12 (AC1009) because it is the version every CAM package,
 * panel-saw optimiser and CAD viewer still reads. Each part is a closed
 * polyline at its true finished size, so the CAM side can profile it with
 * whatever tool and offset the shop runs. Units are inches, the same decimal
 * inches the whole app works in, and the file says so in its header.
 *
 * Layout matches the on-screen cut diagram: the sheet length (grain) runs
 * along X, the sheet width along Y, origin at the sheet's lower-left corner.
 * The diagram draws its first part at the top-left, so Y is flipped here to
 * keep that corner on top when the file is opened.
 */

/** Layer names, so CAM can map each one to a toolpath (or ignore it). */
export const DXF_LAYERS = {
  /** Raw sheet outline. Reference only. */
  sheet: 'SHEET',
  /** Edge-trim boundary: the usable area inside the trim allowance. */
  trim: 'TRIM',
  /** Part outlines. The cut contours. */
  parts: 'PARTS',
  /** Part names and sizes. Not for cutting. */
  labels: 'LABELS',
  /** Grain direction arrow. Not for cutting. */
  grain: 'GRAIN',
} as const;

/** AutoCAD colour index per layer: grey reference, white cuts, green text. */
const LAYER_COLORS: Record<string, number> = {
  SHEET: 8,
  TRIM: 9,
  PARTS: 7,
  LABELS: 3,
  GRAIN: 5,
};

export interface SheetDxfOptions {
  /** Material name, written into the file title block. */
  materialName?: string;
  /** Job name, written into the file title block. */
  jobName?: string;
}

/** Number formatting: fixed precision, no float dust, never "-0". */
function num(n: number): string {
  const r = Math.round(n * 1e6) / 1e6;
  if (Object.is(r, -0) || r === 0) return '0';
  return String(r);
}

/**
 * Text for a DXF string value. R12 files are ASCII, so anything outside
 * printable ASCII is written as an AutoCAD unicode escape (\U+XXXX), which
 * AutoCAD and the common readers turn back into the character.
 */
export function dxfText(s: string): string {
  let out = '';
  for (const ch of s.replace(/[\r\n\t]+/g, ' ')) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x20 && cp <= 0x7e) out += ch;
    else if (cp <= 0xffff) out += `\\U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
    else out += '?';
  }
  return out.trim();
}

class DxfWriter {
  private lines: string[] = [];

  pair(code: number, value: string | number): this {
    this.lines.push(String(code), typeof value === 'number' ? num(value) : value);
    return this;
  }

  /** Integer group codes (flags, colours) must not go through num(). */
  int(code: number, value: number): this {
    this.lines.push(String(code), String(Math.trunc(value)));
    return this;
  }

  point(x: number, y: number, base = 10): this {
    return this.pair(base, x).pair(base + 10, y).pair(base + 20, 0);
  }

  toString(): string {
    return this.lines.join('\n') + '\n';
  }
}

function closedRect(w: DxfWriter, layer: string, x: number, y: number, width: number, height: number) {
  w.pair(0, 'POLYLINE').pair(8, layer).int(66, 1).point(0, 0).int(70, 1);
  const corners: [number, number][] = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
  for (const [cx, cy] of corners) w.pair(0, 'VERTEX').pair(8, layer).point(cx, cy);
  w.pair(0, 'SEQEND').pair(8, layer);
}

function closedPolyline(w: DxfWriter, layer: string, pts: [number, number][]) {
  w.pair(0, 'POLYLINE').pair(8, layer).int(66, 1).point(0, 0).int(70, 1);
  for (const [cx, cy] of pts) w.pair(0, 'VERTEX').pair(8, layer).point(cx, cy);
  w.pair(0, 'SEQEND').pair(8, layer);
}

function text(w: DxfWriter, layer: string, x: number, y: number, height: number, value: string) {
  const v = dxfText(value);
  if (!v) return;
  // Centred both ways (72 = 1 centre, 73 = 2 middle). With any justification
  // set, R12 places the text by the second alignment point (11/21).
  w.pair(0, 'TEXT')
    .pair(8, layer)
    .point(x, y)
    .pair(40, height)
    .pair(1, v)
    .int(72, 1)
    .point(x, y, 11)
    .int(73, 2);
}

function line(w: DxfWriter, layer: string, x1: number, y1: number, x2: number, y2: number) {
  w.pair(0, 'LINE').pair(8, layer).point(x1, y1).point(x2, y2, 11);
}

/** Text height that fits a part: readable, never wider than the part allows. */
function labelHeight(partW: number, partH: number): number {
  return Math.max(0.25, Math.min(1.25, partH / 5, partW / 14));
}

/** Finished length × width of a placement, as the cut list states it. */
export function placementSize(p: { w: number; h: number; rotated: boolean }): { length: number; width: number } {
  return p.rotated ? { length: p.h, width: p.w } : { length: p.w, width: p.h };
}

/** One sheet layout as a DXF R12 document. */
export function sheetToDxf(sheet: NestedSheet, opts: SheetDxfOptions = {}): string {
  const W = sheet.sheetLength; // X extent, along the grain
  const H = sheet.sheetWidth; // Y extent
  const w = new DxfWriter();

  // HEADER: version, units (1 = inches), imperial drawing, and extents.
  w.pair(0, 'SECTION').pair(2, 'HEADER');
  w.pair(9, '$ACADVER').pair(1, 'AC1009');
  w.pair(9, '$INSUNITS').int(70, 1);
  w.pair(9, '$MEASUREMENT').int(70, 0);
  w.pair(9, '$EXTMIN').point(0, 0);
  w.pair(9, '$EXTMAX').point(W, H);
  w.pair(9, '$LIMMIN').pair(10, 0).pair(20, 0);
  w.pair(9, '$LIMMAX').pair(10, W).pair(20, H);
  w.pair(0, 'ENDSEC');

  // TABLES: one linetype and the layers every entity below refers to.
  const layers = Object.values(DXF_LAYERS);
  w.pair(0, 'SECTION').pair(2, 'TABLES');
  w.pair(0, 'TABLE').pair(2, 'LTYPE').int(70, 1);
  w.pair(0, 'LTYPE').pair(2, 'CONTINUOUS').int(70, 0).pair(3, 'Solid line').int(72, 65).int(73, 0).pair(40, 0);
  w.pair(0, 'ENDTAB');
  w.pair(0, 'TABLE').pair(2, 'LAYER').int(70, layers.length);
  for (const name of layers) {
    w.pair(0, 'LAYER').pair(2, name).int(70, 0).int(62, LAYER_COLORS[name] ?? 7).pair(6, 'CONTINUOUS');
  }
  w.pair(0, 'ENDTAB');
  w.pair(0, 'ENDSEC');

  // ENTITIES
  w.pair(0, 'SECTION').pair(2, 'ENTITIES');

  closedRect(w, DXF_LAYERS.sheet, 0, 0, W, H);
  if (sheet.trim > 0) {
    closedRect(w, DXF_LAYERS.trim, sheet.trim, sheet.trim, sheet.usableLength, sheet.usableWidth);
  }

  for (const p of sheet.placements) {
    const x = sheet.trim + p.x;
    // Flip Y so the diagram's top-left corner stays top-left in the file.
    const y = H - (sheet.trim + p.y) - p.h;
    // A notched part is cut to its real outline, not its bounding rectangle.
    const outline = placementOutline(p);
    if (outline) {
      closedPolyline(
        w,
        DXF_LAYERS.parts,
        outline.map(([px, py]) => [sheet.trim + px, H - (sheet.trim + py)]),
      );
    } else {
      closedRect(w, DXF_LAYERS.parts, x, y, p.w, p.h);
    }

    const { length, width } = placementSize(p);
    const th = labelHeight(p.w, p.h);
    const cx = x + p.w / 2;
    const cy = y + p.h / 2;
    text(w, DXF_LAYERS.labels, cx, cy + th * 0.7, th, p.name);
    text(
      w,
      DXF_LAYERS.labels,
      cx,
      cy - th * 0.7,
      th * 0.8,
      `${p.cabinetName} ${formatFrac(length)} x ${formatFrac(width)}${p.rotated ? ' ROT' : ''}`,
    );
  }

  // Grain arrow along +X in the bottom-left trim margin.
  const gy = Math.max(0.5, Math.min(sheet.trim, 2) / 2);
  const glen = Math.min(6, W / 4);
  line(w, DXF_LAYERS.grain, 1, gy, 1 + glen, gy);
  line(w, DXF_LAYERS.grain, 1 + glen, gy, 1 + glen - 0.5, gy + 0.25);
  line(w, DXF_LAYERS.grain, 1 + glen, gy, 1 + glen - 0.5, gy - 0.25);

  // Title above the sheet, outside the cut area.
  const title = [opts.jobName, opts.materialName, `Sheet ${sheet.index + 1}`, `${num(W)} x ${num(H)} in`]
    .filter(Boolean)
    .join(' - ');
  w.pair(0, 'TEXT').pair(8, DXF_LAYERS.labels).point(0, H + 1).pair(40, 1).pair(1, dxfText(title));

  w.pair(0, 'ENDSEC');
  w.pair(0, 'EOF');
  return w.toString();
}

/** File-name-safe slug: letters, digits and dashes only. */
export function fileSlug(s: string): string {
  const slug = s
    .normalize('NFKD')
    .replace(/[^\w]+/g, '-')
    .replace(/_/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return slug || 'job';
}

/** File name for one sheet, unique within a job. */
export function sheetDxfName(jobName: string, materialName: string, sheetIndex: number): string {
  return `${fileSlug(jobName)}-${fileSlug(materialName)}-sheet-${sheetIndex + 1}.dxf`;
}
