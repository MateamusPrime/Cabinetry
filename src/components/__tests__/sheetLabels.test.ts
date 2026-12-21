import { describe, expect, it } from 'vitest';
import { chooseLayout, LABEL_MAX_PX, LABEL_MIN_PX, textWidth } from '../sheetLabels';

/**
 * Every part on a cut diagram has to say what it is. These pin down which
 * label a part gets for the room it has on screen.
 */
describe('chooseLayout', () => {
  it('stacks name over size at full size on a roomy part', () => {
    expect(chooseLayout('Side', '34 1/2 × 23 1/4', 400, 250)).toEqual({ kind: 'stack', size: LABEL_MAX_PX, vertical: false });
  });

  it('puts name and size on one line on a long thin strip', () => {
    const l = chooseLayout('Top Stretcher', '34 9/16 × 4', 400, 20);
    expect(l.kind).toBe('line');
    expect(l.vertical).toBe(false);
  });

  it('turns the label to run along a tall narrow part', () => {
    const l = chooseLayout('Stile', '30 × 1 1/2', 22, 300);
    expect(l.kind === 'line' || l.kind === 'stack').toBe(true);
    expect(l.vertical).toBe(true);
  });

  it('falls back to a number when nothing readable fits', () => {
    expect(chooseLayout('Drawer Back', '4 × 3', 30, 18).kind).toBe('number');
  });

  it('never goes below the smallest readable size', () => {
    for (const [w, h] of [[60, 40], [120, 14], [14, 120], [800, 600]]) {
      const l = chooseLayout('Adjustable Shelf', '34 7/16 × 11 5/16', w, h);
      expect(l.size).toBeGreaterThanOrEqual(LABEL_MIN_PX);
      expect(l.size).toBeLessThanOrEqual(LABEL_MAX_PX);
    }
  });

  it('only picks a layout whose text fits inside the part', () => {
    const name = 'Deck / Bottom (corner)';
    const dims = '35 5/16 × 35 5/16';
    for (let w = 20; w <= 400; w += 20) {
      for (let h = 10; h <= 200; h += 10) {
        const l = chooseLayout(name, dims, w, h);
        if (l.kind === 'number') continue;
        const along = l.vertical ? h : w;
        const longest = l.kind === 'stack' ? Math.max(textWidth(name, l.size), textWidth(dims, l.size - 1)) : textWidth(name, l.size) + textWidth(dims, l.size - 1);
        expect(longest).toBeLessThanOrEqual(along);
      }
    }
  });
});
