import { describe, expect, it } from 'vitest';

import { HISTOGRAM_BOX, histogramGeometry } from './report-histogram';

describe('a histogram’s geometry', () => {
  it('runs one unit per channel and scales to its own tallest one, a hair under the frame', () => {
    const g = histogramGeometry([0, 50, 100, 25, 0])!;
    expect(g.width).toBe(4);
    expect(g.line).toBe('M0 100 L1 53 L2 6 L3 76.5 L4 100');
    // The area closes along the foot.
    expect(g.area.endsWith(`L4 ${HISTOGRAM_BOX.height} L0 ${HISTOGRAM_BOX.height} Z`)).toBe(true);
  });

  it('draws a count of any size the same height: the shape is what is read', () => {
    expect(histogramGeometry([0, 3000, 0])!.line).toBe(histogramGeometry([0, 12, 0])!.line);
  });

  it('keeps only the dividing lines that fall inside the curve', () => {
    expect(histogramGeometry(Array(256).fill(1), [10, 40, 58, 162, 300, -1])!.dividers).toEqual([10, 40, 58, 162]);
  });

  it('draws nothing from fewer than two points', () => {
    expect(histogramGeometry([5])).toBeNull();
    expect(histogramGeometry(null)).toBeNull();
  });
});
