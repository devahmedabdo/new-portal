import { describe, expect, it } from 'vitest';

import { axisIndexes, indexAt, lastLoggedIndex, niceScale, runsOf, smoothPath, xAt, yAt } from './chart-geometry';

describe('niceScale', () => {
  it('starts amounts at zero, on round gridlines', () => {
    expect(niceScale([1830, 2240, 1990], true)).toEqual({ min: 0, max: 2500, ticks: [0, 500, 1000, 1500, 2000, 2500], decimals: 0 });
  });

  it('fits a weight to its own range, never below zero', () => {
    const scale = niceScale([84.2, 83.1, 82.6], false);
    expect(scale.min).toBeGreaterThan(80);
    expect(scale.max).toBeLessThan(86);
    expect(scale.min).toBeLessThanOrEqual(82.6);
    expect(scale.max).toBeGreaterThanOrEqual(84.2);
  });

  it('never prints the same figure on two gridlines', () => {
    const scale = niceScale([82.3, 82.2], false);
    const printed = scale.ticks.map((tick) => tick.toFixed(scale.decimals));
    expect(new Set(printed).size).toBe(printed.length);
  });

  it('keeps a small wobble small', () => {
    const scale = niceScale([82.3, 82.2], false, 4, 2);
    expect(scale.max - scale.min).toBeGreaterThanOrEqual(2);
  });

  it('survives a flat series and an empty one', () => {
    expect(niceScale([0, 0], true).max).toBeGreaterThan(0);
    expect(niceScale([80], false).min).toBeLessThan(80);
    expect(niceScale([], true)).toEqual({ min: 0, max: 1, ticks: [0, 1], decimals: 0 });
  });
});

describe('positions', () => {
  it('spreads points edge to edge, and centres a lone one', () => {
    expect(xAt(0, 7)).toBeLessThan(5);
    expect(xAt(6, 7)).toBeGreaterThan(95);
    expect(xAt(0, 1)).toBe(50);
  });

  it('draws higher values higher up', () => {
    const scale = { min: 0, max: 100, ticks: [], decimals: 0 };
    expect(yAt(100, scale)).toBeLessThan(yAt(0, scale));
    expect(yAt(0, scale)).toBe(100);
  });

  it('finds the point under the pointer', () => {
    expect(indexAt(0, 7)).toBe(0);
    expect(indexAt(1, 7)).toBe(6);
    expect(indexAt(0.5, 7)).toBe(3);
    expect(indexAt(2, 7)).toBe(6);
    expect(indexAt(0.4, 1)).toBe(0);
  });
});

describe('smoothPath', () => {
  it('never overshoots its points', () => {
    const pts = [
      { x: 0, y: 50 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      { x: 30, y: 90 },
    ];
    const ys = [...smoothPath(pts).matchAll(/-?[\d.]+,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    // Every control point stays inside the range the points span.
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...ys)).toBeLessThanOrEqual(90);
  });

  it('is a straight line between two points', () => {
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 10 }])).toBe('M0,0L10,10');
  });
});

describe('runsOf', () => {
  it('breaks the line at a day with nothing logged', () => {
    const runs = runsOf([1, 2, null, 4, null, null, 7, 8], { min: 0, max: 10, ticks: [], decimals: 0 });
    expect(runs.map((r) => r.indexes)).toEqual([[0, 1], [3], [6, 7]]);
  });

  it('runs straight through the gaps when bridged', () => {
    const runs = runsOf([1, null, 3, null, 5], { min: 0, max: 10, ticks: [], decimals: 0 }, true);
    expect(runs.map((r) => r.indexes)).toEqual([[0, 2, 4]]);
  });
});

describe('axisIndexes', () => {
  it('labels every day of a week', () => {
    expect(axisIndexes(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('labels about six points of a month, always the last', () => {
    const indexes = axisIndexes(30);
    expect(indexes.length).toBeLessThanOrEqual(6);
    expect(indexes[0]).toBe(0);
    expect(indexes.at(-1)).toBe(29);
  });
});

describe('lastLoggedIndex', () => {
  it('finds the newest point in any series', () => {
    expect(lastLoggedIndex([{ values: [1, null, null] }, { values: [null, 2, null] }])).toBe(1);
    expect(lastLoggedIndex([{ values: [null, null] }])).toBe(-1);
  });
});
