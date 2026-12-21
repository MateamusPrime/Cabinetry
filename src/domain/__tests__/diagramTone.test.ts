import { describe, expect, it } from 'vitest';
import { diagramTone, luminance, speciesColor } from '../materials';

describe('diagramTone', () => {
  it('keeps a light wood its own colour', () => {
    expect(diagramTone('Maple')).toBe(speciesColor('Maple'));
  });

  it('lifts a dark wood so dark labels still read on it', () => {
    const walnut = diagramTone('Walnut');
    expect(walnut).not.toBe(speciesColor('Walnut'));
    // Dark ink (#141a1e) needs 4.5:1 against the fill.
    const contrast = (luminance(walnut) + 0.05) / (luminance('#141a1e') + 0.05);
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  });
});
