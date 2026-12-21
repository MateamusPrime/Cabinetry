// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useProject } from '../../store/useProject';
import { NestingView } from '../NestingView';

/**
 * Cut diagrams are cut from. A sheet that reports a yield its own rectangles
 * do not support, or draws two parts over each other, sends someone to the
 * panel saw with a layout that cannot be cut.
 */

function projectWith(...presets: string[]) {
  const st = useProject.getState();
  st.newProject('Nesting test');
  st.setActiveWall(useProject.getState().project.room.walls[0].id);
  for (const key of presets) st.addCabinet(key);
  return useProject.getState().project;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The parts drawn on a sheet. Placement rectangles are the ones wrapped in a
 * <g>; the sheet outline and the usable-area dashes sit directly under <svg>,
 * and the grain marker group holds no rectangle at all.
 */
function placements(svg: SVGElement): Rect[] {
  return [...svg.querySelectorAll('g > rect')].map((r) => ({
    x: Number(r.getAttribute('x')),
    y: Number(r.getAttribute('y')),
    w: Number(r.getAttribute('width')),
    h: Number(r.getAttribute('height')),
  }));
}

/** The sheet outline itself, which every part has to stay inside. */
function sheetOutline(svg: SVGElement): Rect {
  const r = svg.querySelector('rect')!;
  return {
    x: Number(r.getAttribute('x')),
    y: Number(r.getAttribute('y')),
    w: Number(r.getAttribute('width')),
    h: Number(r.getAttribute('height')),
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  const slop = 1e-6;
  return (
    a.x < b.x + b.w - slop &&
    b.x < a.x + a.w - slop &&
    a.y < b.y + b.h - slop &&
    b.y < a.y + a.h - slop
  );
}

afterEach(cleanup);

describe('NestingView', () => {
  it('says there is nothing to nest before any cabinets exist', () => {
    projectWith();
    render(<NestingView />);
    expect(screen.getByText('Nothing to nest')).toBeTruthy();
    expect(document.querySelector('svg')).toBeNull();
  });

  it('heads the page with the number of sheets it actually drew', () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);

    const drawn = container.querySelectorAll('.sheet-card').length;
    expect(drawn).toBeGreaterThan(0);
    expect(container.querySelector('.field-hint')?.textContent).toContain(`${drawn} sheets`);
  });

  it('draws one rectangle per part and says so on the card', () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);

    for (const card of container.querySelectorAll('.sheet-card')) {
      const svg = card.querySelector('svg')!;
      const claimed = Number(/(\d+) parts/.exec(card.querySelector('.field-hint')!.textContent!)![1]);
      expect(placements(svg)).toHaveLength(claimed);
    }
  });

  it('keeps every part inside the sheet it is drawn on', () => {
    projectWith('base-2door', 'wall-2door', 'base-3drawer');
    const { container } = render(<NestingView />);

    for (const card of container.querySelectorAll('.sheet-card')) {
      const svg = card.querySelector('svg')!;
      const sheet = sheetOutline(svg);
      for (const p of placements(svg)) {
        expect(p.x).toBeGreaterThanOrEqual(sheet.x - 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(sheet.y - 1e-6);
        expect(p.x + p.w).toBeLessThanOrEqual(sheet.x + sheet.w + 1e-6);
        expect(p.y + p.h).toBeLessThanOrEqual(sheet.y + sheet.h + 1e-6);
      }
    }
  });

  it('never draws two parts over each other', () => {
    projectWith('base-2door', 'wall-2door', 'base-3drawer', 'base-4drawer');
    const { container } = render(<NestingView />);

    for (const card of container.querySelectorAll('.sheet-card')) {
      const parts = placements(card.querySelector('svg')!);
      for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) {
          expect(overlaps(parts[i], parts[j])).toBe(false);
        }
      }
    }
  });

  it('reports a yield the drawn rectangles actually support', () => {
    projectWith('base-2door', 'wall-2door', 'base-3drawer');
    const { container } = render(<NestingView />);

    for (const card of container.querySelectorAll('.sheet-card')) {
      const svg = card.querySelector('svg')!;
      const sheet = sheetOutline(svg);
      const used = placements(svg).reduce((a, p) => a + p.w * p.h, 0);
      const fromDiagram = (used / (sheet.w * sheet.h)) * 100;

      const shown = Number(/(\d+)% used/.exec(card.querySelector('.field-hint')!.textContent!)![1]);
      // The card rounds to a whole percent, so allow that much drift.
      expect(Math.abs(shown - fromDiagram)).toBeLessThan(1);
    }
  });

  it('states the offcut left on each sheet', () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);

    for (const card of container.querySelectorAll('.sheet-card')) {
      const hint = card.querySelector('.field-hint')!.textContent!;
      const offcut = Number(/([\d.]+) sq ft offcut/.exec(hint)![1]);
      const svg = card.querySelector('svg')!;
      const sheet = sheetOutline(svg);
      const full = (sheet.w * sheet.h) / 144;

      expect(offcut).toBeGreaterThanOrEqual(0);
      expect(offcut).toBeLessThanOrEqual(full + 1e-6);
    }
  });

  /** Render with the sheet card measured at `width` CSS pixels. */
  function renderAt(width: number) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON() {},
    } as DOMRect);
    return render(<NestingView />);
  }

  /** Screen pixels per drawing unit: the svg fills its card's width. */
  function pxPerUnit(svg: SVGElement, width: number): number {
    const [, , vw] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    return width / vw;
  }

  it('sizes every label in screen pixels, the same on a wide screen as a narrow one', () => {
    for (const width of [480, 900, 1600]) {
      projectWith('base-2door', 'wall-2door', 'base-3drawer');
      const { container, unmount } = renderAt(width);
      for (const svg of container.querySelectorAll<SVGElement>('.sheet-svg')) {
        const k = pxPerUnit(svg, width);
        for (const t of svg.querySelectorAll('.sheet-part text, .sheet-part tspan')) {
          const fs = t.getAttribute('font-size');
          if (!fs) continue;
          const px = Number(fs) * k;
          expect(px).toBeGreaterThanOrEqual(9 - 1e-6);
          expect(px).toBeLessThanOrEqual(13 + 1e-6);
        }
      }
      unmount();
      vi.restoreAllMocks();
    }
  });

  it('labels every part with its name and size, or a number listed under the sheet', () => {
    for (const width of [420, 1270]) {
      projectWith('base-2door', 'wall-2door', 'base-3drawer', 'base-4drawer');
      const { container, unmount } = renderAt(width);
      for (const card of container.querySelectorAll('.sheet-card')) {
        const parts = [...card.querySelectorAll('.sheet-part')];
        const numbers: string[] = [];
        for (const g of parts) {
          const texts = [...g.querySelectorAll(':scope > text, :scope > g > text')];
          expect(texts.length).toBeGreaterThan(0);
          const shown = texts.map((t) => t.textContent ?? '').join(' ');
          const title = g.querySelector('title')!.textContent!;
          const [, name] = title.split(' · ');
          if (/^\d+$/.test(shown)) numbers.push(shown);
          else {
            expect(shown).toContain(name);
            expect(shown).toMatch(/×/);
          }
        }
        const legend = [...card.querySelectorAll('.sheet-legend li b')].map((b) => b.textContent);
        expect(legend).toEqual(numbers);
        expect(numbers).toEqual(numbers.map((_, i) => String(i + 1)));
      }
      unmount();
      vi.restoreAllMocks();
    }
  });

  it('numbers the small parts on a narrow screen rather than leaving them blank', () => {
    projectWith('base-2door', 'wall-2door', 'base-3drawer', 'base-4drawer');
    const { container } = renderAt(320);
    expect(container.querySelectorAll('.sheet-legend li').length).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });

  it('keeps the sheet size and yield in the card header, not drawn over the sheet', () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);
    for (const card of container.querySelectorAll('.sheet-card')) {
      expect(card.querySelector('.field-hint')!.textContent).toMatch(/^\d+" × \d+" · \d+ parts · \d+% used/);
      const drawn = card.querySelector('svg')!.textContent ?? '';
      expect(drawn).not.toMatch(/kerf|% used/);
      // Grain direction is still marked on every sheet.
      expect(card.querySelector('.sheet-grain')?.textContent).toContain('Grain');
    }
  });

  it('fills parts with their material colour and lists the cabinets on each sheet', () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);
    for (const card of container.querySelectorAll('.sheet-card')) {
      const listed = new Set([...card.querySelectorAll<HTMLElement>('.sheet-key-cab')].map((k) => k.textContent!.replace(/ \d+$/, '')));
      const fills = new Set<string>();
      for (const g of card.querySelectorAll('.sheet-part')) {
        const cab = g.querySelector('title')!.textContent!.split(' · ')[0];
        expect(listed.has(cab)).toBe(true);
        fills.add(g.querySelector('rect')!.getAttribute('fill')!);
      }
      // One sheet is one material, so every part on it shares one colour.
      expect(fills.size).toBe(1);
      expect(listed.size).toBeGreaterThan(0);
    }
  });

  it('picks out one cabinet in green on every sheet, following the design selection', () => {
    projectWith('base-2door', 'wall-2door');
    const st = useProject.getState();
    const [base] = st.project.cabinets;
    st.select(base.id);
    const { container } = render(<NestingView />);

    const picked = [...container.querySelectorAll('.sheet-part.picked')];
    expect(picked.length).toBeGreaterThan(0);
    for (const g of picked) expect(g.querySelector('title')!.textContent).toContain(base.name);
    expect(screen.getByText(new RegExp(`${base.name} has parts on \\d+ sheets?`))).toBeTruthy();

    // Clicking the picked cabinet's name on a sheet clears it.
    fireEvent.click(container.querySelector('.sheet-key-cab.picked')!);
    expect(useProject.getState().selectedCabinetId).toBeNull();
    expect(container.querySelectorAll('.sheet-part.picked').length).toBe(0);
  });

  it('calls out parts too big for the sheet instead of dropping them', () => {
    const st = useProject.getState();
    projectWith('base-2door');
    // A sheet no real supplier stocks, so the carcass parts cannot be cut.
    st.updateMaterial('ply-prefin-maple-34', { sheetWidth: 12, sheetLength: 12 });

    const { container } = render(<NestingView />);

    expect(screen.getByText(/will not fit on a sheet/)).toBeTruthy();

    const reasons = [...container.querySelectorAll('.alert.bad li')].map((l) => l.textContent ?? '');
    expect(reasons.length).toBeGreaterThan(0);
    for (const line of reasons) {
      // Each entry has to identify the part and say why it could not be cut.
      expect(line).toMatch(/^Base 1 — .+ \(.+" × .+"\): .+/);
    }
    // Grain is the blocker here: these would fit turned, but the ply is grained.
    expect(reasons.some((r) => /Does not fit with grain running along/.test(r))).toBe(true);
  });

  it('caps the unplaced list but still counts them all in the heading', () => {
    const st = useProject.getState();
    projectWith('base-2door');
    st.updateMaterial('ply-prefin-maple-34', { sheetWidth: 12, sheetLength: 12 });

    const { container } = render(<NestingView />);
    const heading = screen.getByText(/will not fit on a sheet/).textContent ?? '';
    const counted = Number(/^(\d+) part/.exec(heading)![1]);
    const listed = container.querySelectorAll('.alert.bad li').length;

    expect(listed).toBeLessThanOrEqual(6);
    expect(counted).toBeGreaterThanOrEqual(listed);
  });

  it('counts a single unplaced part in the singular', () => {
    const st = useProject.getState();
    projectWith('base-2door');
    st.updateMaterial('ply-prefin-maple-34', { sheetWidth: 12, sheetLength: 12 });

    render(<NestingView />);
    const heading = screen.getByText(/will not fit on a sheet/).textContent ?? '';
    const count = Number(/^(\d+) part/.exec(heading)![1]);

    expect(heading).toBe(`${count} part${count === 1 ? '' : 's'} will not fit on a sheet`);
  });

  it('plans solid lumber as a board-foot buy rather than a diagram', () => {
    projectWith('base-2door');
    const { container } = render(<NestingView />);

    expect(screen.getByText('Solid Lumber')).toBeTruthy();
    const hint = [...container.querySelectorAll('.field-hint')].find((e) =>
      /bd ft net → buy/.test(e.textContent ?? ''),
    );
    expect(hint).toBeTruthy();

    const [net, gross] = [...hint!.textContent!.matchAll(/([\d.]+) bd ft/g)].map((m) => Number(m[1]));
    // The buy allows for waste, so it can never come in under the net need.
    expect(gross).toBeGreaterThanOrEqual(net);
  });
});

describe('NestingView DXF export', () => {
  let captured: { blob: Blob; name: string }[] = [];

  beforeEach(() => {
    captured = [];
    let pending: Blob | null = null;
    // jsdom implements Blob but not object URLs or anchor navigation.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      captured.push({ blob: pending!, name: this.download });
    });
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (b: Blob) => {
        pending = b;
        return 'blob:captured';
      },
      revokeObjectURL: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('offers a DXF download on every sheet', () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);
    for (const card of container.querySelectorAll('.sheet-card')) {
      expect(card.querySelector('button')?.textContent).toBe('DXF');
    }
  });

  it('downloads the sheet it sits on as a DXF with a part outline per placement', async () => {
    projectWith('base-2door', 'wall-2door');
    const { container } = render(<NestingView />);
    const card = container.querySelector('.sheet-card')!;
    const claimed = Number(/(\d+) parts/.exec(card.querySelector('.field-hint')!.textContent!)![1]);

    fireEvent.click(card.querySelector('button')!);
    expect(captured).toHaveLength(1);
    expect(captured[0].name).toMatch(/^nesting-test-.+-sheet-1\.dxf$/);

    const text = await captured[0].blob.text();
    expect(text.startsWith('0\nSECTION\n2\nHEADER\n')).toBe(true);
    expect(text.endsWith('0\nEOF\n')).toBe(true);
    const outlines = text.match(/0\nPOLYLINE\n8\nPARTS\n/g) ?? [];
    expect(outlines).toHaveLength(claimed);
  });

  it('zips every sheet of the job in one download', async () => {
    projectWith('base-2door', 'wall-2door', 'base-3drawer');
    const { container } = render(<NestingView />);
    const sheets = container.querySelectorAll('.sheet-card').length;

    fireEvent.click(screen.getByText('Export DXF (.zip)'));
    expect(captured).toHaveLength(1);
    expect(captured[0].name).toBe('nesting-test-sheets-dxf.zip');

    const bytes = new Uint8Array(await captured[0].blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    // End-of-central-directory record carries the file count.
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(bytes.length - 12, true)).toBe(sheets);
  });

  it('hides the zip export when there are no sheets to cut', () => {
    projectWith();
    render(<NestingView />);
    expect(screen.queryByText('Export DXF (.zip)')).toBeNull();
  });
});
