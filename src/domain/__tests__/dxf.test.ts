import { describe, expect, it } from 'vitest';
import { nestSheetMaterial, type NestedSheet } from '../nesting';
import { DXF_LAYERS, dxfText, fileSlug, sheetDxfName, sheetToDxf } from '../dxf';
import { crc32, makeZip } from '../zip';
import type { Part, SheetMaterial } from '../types';

/**
 * The DXF goes straight to a CNC router or panel-saw optimiser. A file that
 * does not parse, or that puts a part a sixteenth off, costs a sheet of ply.
 * So these tests read the file back with an independent parser and check the
 * geometry against the nest, rather than trusting the writer.
 */

// ---------------------------------------------------------------------------
// A small, strict DXF reader: enough to prove the file is well formed.
// ---------------------------------------------------------------------------

interface Pair {
  code: number;
  value: string;
}

interface Entity {
  type: string;
  pairs: Pair[];
  /** For POLYLINE: its VERTEX entities, in order. */
  vertices?: Entity[];
}

interface ParsedDxf {
  header: Map<string, Pair[]>;
  layers: Map<string, Pair[]>;
  entities: Entity[];
  sections: string[];
}

function toPairs(text: string): Pair[] {
  const lines = text.split('\n');
  // Writer ends with a newline, so the last split element is empty.
  expect(lines[lines.length - 1]).toBe('');
  lines.pop();
  expect(lines.length % 2).toBe(0);
  const pairs: Pair[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const raw = lines[i].trim();
    expect(raw, `group code at line ${i + 1}`).toMatch(/^-?\d+$/);
    const code = Number(raw);
    const value = lines[i + 1];
    // Codes 10-59 are floats, 60-79 integers: both must read as numbers.
    if (code >= 10 && code < 80) {
      expect(Number.isFinite(Number(value)), `numeric value for code ${code}: "${value}"`).toBe(true);
    }
    if (code >= 60 && code < 80) expect(value).toMatch(/^-?\d+$/);
    // R12 is ASCII.
    expect(/^[\x20-\x7e]*$/.test(value), `ASCII value "${value}"`).toBe(true);
    pairs.push({ code, value });
  }
  return pairs;
}

function num(e: Entity | Pair[], code: number): number {
  const pairs = Array.isArray(e) ? e : e.pairs;
  const p = pairs.find((x) => x.code === code);
  expect(p, `group code ${code}`).toBeTruthy();
  return Number(p!.value);
}

function str(e: Entity, code: number): string {
  const p = e.pairs.find((x) => x.code === code);
  expect(p, `group code ${code} on ${e.type}`).toBeTruthy();
  return p!.value;
}

function parseDxf(text: string): ParsedDxf {
  const pairs = toPairs(text);
  const out: ParsedDxf = { header: new Map(), layers: new Map(), entities: [], sections: [] };

  let i = 0;
  const next = () => pairs[i++];
  // Read one "0 TYPE ..." group up to the next code-0 pair.
  const group = (): Entity => {
    const start = next();
    expect(start.code).toBe(0);
    const body: Pair[] = [];
    while (i < pairs.length && pairs[i].code !== 0) body.push(next());
    return { type: start.value, pairs: body };
  };

  while (i < pairs.length) {
    const g = group();
    if (g.type === 'EOF') {
      expect(i).toBe(pairs.length);
      break;
    }
    expect(g.type).toBe('SECTION');
    const name = g.pairs.find((p) => p.code === 2)!.value;
    out.sections.push(name);

    if (name === 'HEADER') {
      // The header is one group of 9/$VAR pairs followed by their values.
      let current = '';
      for (const p of g.pairs.slice(1)) {
        if (p.code === 9) {
          current = p.value;
          out.header.set(current, []);
        } else out.header.get(current)!.push(p);
      }
      expect(group().type).toBe('ENDSEC');
      continue;
    }

    for (;;) {
      expect(i, `section ${name} is closed by ENDSEC`).toBeLessThan(pairs.length);
      const e = group();
      if (e.type === 'ENDSEC') break;
      if (name === 'TABLES') {
        if (e.type === 'LAYER') out.layers.set(str(e, 2), e.pairs);
        continue;
      }
      if (name === 'ENTITIES') {
        if (e.type === 'POLYLINE') {
          e.vertices = [];
          for (;;) {
            const v = group();
            if (v.type === 'SEQEND') break;
            expect(v.type).toBe('VERTEX');
            e.vertices.push(v);
          }
        } else {
          expect(['VERTEX', 'SEQEND']).not.toContain(e.type);
        }
        out.entities.push(e);
      }
    }
  }
  expect(pairs[pairs.length - 1]).toEqual({ code: 0, value: 'EOF' });
  return out;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function polyBox(e: Entity): Box {
  const xs = e.vertices!.map((v) => num(v, 10));
  const ys = e.vertices!.map((v) => num(v, 20));
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

const onLayer = (dxf: ParsedDxf, type: string, layer: string) =>
  dxf.entities.filter((e) => e.type === type && str(e, 8) === layer);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const material: SheetMaterial = {
  id: 'test-ply',
  kind: 'sheet',
  name: 'Test Ply',
  species: 'Birch',
  thickness: 0.75,
  sheetWidth: 48,
  sheetLength: 96,
  costPerSheet: 90,
  hasGrain: true,
  finishGrade: 'stain',
};

const part = (name: string, length: number, width: number, qty: number, grain: Part['grain'] = 'length'): Part => ({
  id: `${name}-${length}x${width}`,
  cabinetId: 'c1',
  cabinetName: 'Base 1',
  name,
  category: 'side',
  materialId: 'test-ply',
  length,
  width,
  thickness: 0.75,
  qty,
  grain,
  banded: { front: false, back: false, left: false, right: false },
});

function nested(): NestedSheet[] {
  const res = nestSheetMaterial(
    [part('Side', 34.5, 23.25, 4), part('Shelf', 30, 11.25, 6, 'none'), part('Back', 30, 22.5, 2), part('Stretcher', 28.5, 4, 3)],
    material,
    0.125,
    0.25,
  );
  expect(res.unplaced).toHaveLength(0);
  return res.sheets;
}

// ---------------------------------------------------------------------------

describe('sheetToDxf', () => {
  it('writes a well-formed DXF R12 document', () => {
    const dxf = parseDxf(sheetToDxf(nested()[0]));
    expect(dxf.sections).toEqual(['HEADER', 'TABLES', 'ENTITIES']);
    expect(dxf.header.get('$ACADVER')![0].value).toBe('AC1009');
  });

  it('declares inches, since every dimension in the app is decimal inches', () => {
    const dxf = parseDxf(sheetToDxf(nested()[0]));
    expect(num(dxf.header.get('$INSUNITS')!, 70)).toBe(1);
    expect(num(dxf.header.get('$MEASUREMENT')!, 70)).toBe(0);
  });

  it('declares every layer an entity is drawn on', () => {
    const dxf = parseDxf(sheetToDxf(nested()[0]));
    for (const e of dxf.entities) expect(dxf.layers.has(str(e, 8)), `layer ${str(e, 8)}`).toBe(true);
    expect([...dxf.layers.keys()].sort()).toEqual(Object.values(DXF_LAYERS).sort());
  });

  it('draws the full sheet outline at true size', () => {
    const sheet = nested()[0];
    const dxf = parseDxf(sheetToDxf(sheet));
    const [outline] = onLayer(dxf, 'POLYLINE', DXF_LAYERS.sheet);
    expect(polyBox(outline)).toEqual({ minX: 0, minY: 0, maxX: sheet.sheetLength, maxY: sheet.sheetWidth });
    const header = dxf.header.get('$EXTMAX')!;
    expect(num(header, 10)).toBe(sheet.sheetLength);
    expect(num(header, 20)).toBe(sheet.sheetWidth);
  });

  it('draws the trim line inset by the trim allowance', () => {
    const sheet = nested()[0];
    const dxf = parseDxf(sheetToDxf(sheet));
    const [trim] = onLayer(dxf, 'POLYLINE', DXF_LAYERS.trim);
    const b = polyBox(trim);
    expect(b.minX).toBeCloseTo(0.25, 9);
    expect(b.minY).toBeCloseTo(0.25, 9);
    expect(b.maxX).toBeCloseTo(sheet.sheetLength - 0.25, 9);
    expect(b.maxY).toBeCloseTo(sheet.sheetWidth - 0.25, 9);
  });

  it('leaves the trim line out when there is no trim', () => {
    const res = nestSheetMaterial([part('Side', 34.5, 23.25, 2)], material, 0.125, 0);
    const dxf = parseDxf(sheetToDxf(res.sheets[0]));
    expect(onLayer(dxf, 'POLYLINE', DXF_LAYERS.trim)).toHaveLength(0);
  });

  it('writes one closed four-corner outline per part, at the placed size', () => {
    for (const sheet of nested()) {
      const dxf = parseDxf(sheetToDxf(sheet));
      const outlines = onLayer(dxf, 'POLYLINE', DXF_LAYERS.parts);
      expect(outlines).toHaveLength(sheet.placements.length);

      const sizes = outlines.map((o) => {
        expect(num(o, 70) & 1, 'closed flag').toBe(1);
        expect(o.vertices).toHaveLength(4);
        const b = polyBox(o);
        return `${(b.maxX - b.minX).toFixed(6)}x${(b.maxY - b.minY).toFixed(6)}`;
      });
      const expected = sheet.placements.map((p) => `${p.w.toFixed(6)}x${p.h.toFixed(6)}`);
      expect(sizes.sort()).toEqual(expected.sort());
    }
  });

  it('puts each part where the cut diagram does, with the diagram top-left kept top-left', () => {
    for (const sheet of nested()) {
      const dxf = parseDxf(sheetToDxf(sheet));
      const boxes = onLayer(dxf, 'POLYLINE', DXF_LAYERS.parts).map(polyBox);
      sheet.placements.forEach((p, i) => {
        const b = boxes[i];
        expect(b.minX).toBeCloseTo(sheet.trim + p.x, 9);
        // The diagram's y runs down from the top edge; DXF y runs up.
        expect(b.maxY).toBeCloseTo(sheet.sheetWidth - sheet.trim - p.y, 9);
      });
    }
  });

  it('keeps every part inside the trim line and clear of every other part', () => {
    for (const sheet of nested()) {
      const dxf = parseDxf(sheetToDxf(sheet));
      const boxes = onLayer(dxf, 'POLYLINE', DXF_LAYERS.parts).map(polyBox);
      const slop = 1e-6;
      for (const b of boxes) {
        expect(b.minX).toBeGreaterThanOrEqual(sheet.trim - slop);
        expect(b.minY).toBeGreaterThanOrEqual(sheet.trim - slop);
        expect(b.maxX).toBeLessThanOrEqual(sheet.sheetLength - sheet.trim + slop);
        expect(b.maxY).toBeLessThanOrEqual(sheet.sheetWidth - sheet.trim + slop);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const c = boxes[j];
          const overlap = a.minX < c.maxX - slop && c.minX < a.maxX - slop && a.minY < c.maxY - slop && c.minY < a.maxY - slop;
          expect(overlap).toBe(false);
        }
      }
    }
  });

  it('labels each part with its name, cabinet and finished size, inside the part', () => {
    const sheet = nested()[0];
    const dxf = parseDxf(sheetToDxf(sheet));
    const outlines = onLayer(dxf, 'POLYLINE', DXF_LAYERS.parts).map(polyBox);
    // Part labels are centred on an alignment point; the title is not.
    const labels = onLayer(dxf, 'TEXT', DXF_LAYERS.labels).filter((t) => t.pairs.some((p) => p.code === 11));

    sheet.placements.forEach((p, i) => {
      const b = outlines[i];
      const inside = labels.filter((t) => {
        const x = num(t, 11);
        const y = num(t, 21);
        return x > b.minX && x < b.maxX && y > b.minY && y < b.maxY;
      });
      const texts = inside.map((t) => str(t, 1));
      expect(texts).toContain(p.name);
      const length = p.rotated ? p.h : p.w;
      expect(texts.some((t) => t.startsWith('Base 1 ') && t.includes(' x '))).toBe(true);
      expect(texts.join(' ')).toContain(String(Math.floor(length)));
    });
  });

  it('marks a turned part so the operator knows the grain is crosswise', () => {
    const res = nestSheetMaterial([part('Filler', 40, 30, 1, 'none'), part('Side', 90, 40, 1)], material, 0.125, 0.25);
    const sheet = res.sheets.find((s) => s.placements.some((p) => p.rotated));
    if (!sheet) return; // The packer found no reason to turn one.
    const labels = onLayer(parseDxf(sheetToDxf(sheet)), 'TEXT', DXF_LAYERS.labels).map((t) => str(t, 1));
    expect(labels.some((l) => l.endsWith(' ROT'))).toBe(true);
  });

  it('gives every text a positive height', () => {
    const dxf = parseDxf(sheetToDxf(nested()[0]));
    for (const t of dxf.entities.filter((e) => e.type === 'TEXT')) expect(num(t, 40)).toBeGreaterThan(0);
  });

  it('titles the file with the job, material and sheet number', () => {
    const sheet = nested()[1] ?? nested()[0];
    const dxf = parseDxf(sheetToDxf(sheet, { jobName: 'Smith Kitchen', materialName: '3/4 Maple Ply' }));
    const texts = dxf.entities.filter((e) => e.type === 'TEXT').map((t) => str(t, 1));
    expect(texts.some((t) => t.includes('Smith Kitchen') && t.includes('3/4 Maple Ply') && t.includes(`Sheet ${sheet.index + 1}`))).toBe(true);
  });

  it('escapes characters outside ASCII instead of writing raw bytes', () => {
    const sheet = nested()[0];
    const named: NestedSheet = { ...sheet, placements: sheet.placements.map((p) => ({ ...p, name: 'Côté × 2' })) };
    const text = sheetToDxf(named);
    parseDxf(text); // ASCII-only is asserted inside the reader.
    expect(text).toContain('C\\U+00F4t\\U+00E9 \\U+00D7 2');
  });

  it('never writes negative zero or float dust', () => {
    const text = sheetToDxf(nested()[0]);
    expect(text).not.toMatch(/\n-0\n/);
    expect(text).not.toMatch(/\d\.\d{7,}/);
  });

  it('draws a grain arrow along the sheet length', () => {
    const dxf = parseDxf(sheetToDxf(nested()[0]));
    const lines = onLayer(dxf, 'LINE', DXF_LAYERS.grain);
    expect(lines.length).toBeGreaterThan(0);
    const shaft = lines[0];
    expect(num(shaft, 20)).toBe(num(shaft, 21));
    expect(num(shaft, 11)).toBeGreaterThan(num(shaft, 10));
  });
});

describe('dxfText', () => {
  it('flattens line breaks and tabs to one line', () => {
    expect(dxfText('Left\nside\tpanel')).toBe('Left side panel');
  });
});

describe('DXF file names', () => {
  it('names each sheet by job, material and sheet number', () => {
    expect(sheetDxfName('Smith Kitchen', '3/4" Maple Ply', 0)).toBe('smith-kitchen-3-4-maple-ply-sheet-1.dxf');
  });

  it('never produces an empty name', () => {
    expect(fileSlug('   ')).toBe('job');
    expect(fileSlug('***')).toBe('job');
  });
});

// ---------------------------------------------------------------------------

/** Read a stored-only ZIP back, checking signatures, sizes and CRCs. */
function readZip(bytes: Uint8Array): { name: string; text: string }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(view.getUint32(eocd, true)).toBe(0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  expect(cdOffset + cdSize).toBe(eocd);

  const dec = new TextDecoder();
  const out: { name: string; text: string }[] = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));

    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint16(local + 8, true)).toBe(0); // stored
    expect(view.getUint32(local + 14, true)).toBe(crc);
    const localNameLen = view.getUint16(local + 26, true);
    const extra = view.getUint16(local + 28, true);
    const dataStart = local + 30 + localNameLen + extra;
    const data = bytes.subarray(dataStart, dataStart + size);
    expect(crc32(data)).toBe(crc);

    out.push({ name, text: dec.decode(data) });
    p += 46 + nameLen;
  }
  return out;
}

describe('makeZip', () => {
  it('computes the standard CRC-32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('round-trips every sheet file byte for byte', () => {
    const sheets = nested();
    const files = sheets.map((s) => ({ name: sheetDxfName('Job', 'Test Ply', s.index), data: sheetToDxf(s) }));
    const back = readZip(makeZip(files, new Date(2026, 11, 5, 10, 30)));
    expect(back.map((f) => f.name)).toEqual(files.map((f) => f.name));
    back.forEach((f, i) => {
      expect(f.text).toBe(files[i].data);
      parseDxf(f.text);
    });
  });

  it('refuses two files with the same name rather than hiding one', () => {
    expect(() => makeZip([{ name: 'a.dxf', data: '' }, { name: 'a.dxf', data: '' }])).toThrow(/Duplicate/);
  });

  it('writes a valid empty archive', () => {
    expect(readZip(makeZip([]))).toEqual([]);
  });
});
