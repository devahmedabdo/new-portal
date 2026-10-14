/**
 * The arithmetic behind `app-line-chart`, kept pure so it is tested without
 * rendering anything.
 *
 * Coordinates are PERCENT of the plot box (0–100 on both axes, y downwards).
 * The SVG layers stretch to the box (`preserveAspectRatio="none"` with
 * non-scaling strokes) and the HTML layers — dots, labels, the crosshair —
 * are positioned with the same percentages, so the chart fits any width
 * without measuring the element.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
  /** Decimals the tick figures need: 0.05 steps need two, or 82.2 would be printed twice. */
  decimals: number;
}

/** Room above the highest tick, so a peak never touches the card's edge. */
const TOP = 6;
/** Room at each side, so the first and last dots are not cut in half. */
const SIDE = 3;

function niceStep(range: number, count: number): number {
  const raw = range / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const n = raw / magnitude;
  // To the NEAREST round step (as d3 does), not always up: 560 → 500, not
  // 1000, which would leave a third of the chart empty above the line.
  const step = n >= Math.SQRT2 * 5 ? 10 : n >= Math.sqrt(10) ? 5 : n >= Math.SQRT2 ? 2 : 1;
  return step * magnitude;
}

/**
 * Round numbers to draw the gridlines at.
 *
 * `zero` starts the scale at 0 — right for calories and grams, where the
 * height of the line IS the amount. Weight is the opposite: 82 → 81 kg is the
 * whole story, and on a scale from 0 it would be a flat line.
 *
 * `minSpan` is the smallest range the scale may show, so that a 0.1 kg wobble
 * is not stretched to the full height of the chart and read as a plunge.
 */
export function niceScale(values: readonly number[], zero: boolean, count = 4, minSpan = 0): Scale {
  if (!values.length) return { min: 0, max: 1, ticks: [0, 1], decimals: 0 };
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (zero) lo = Math.min(0, lo);
  if (hi - lo < minSpan) {
    const middle = (hi + lo) / 2;
    lo = zero ? lo : middle - minSpan / 2;
    hi = zero ? lo + minSpan : middle + minSpan / 2;
  }
  if (hi === lo) {
    const pad = Math.abs(hi) * 0.1 || 1;
    hi += pad;
    if (!zero) lo -= pad;
  } else if (!zero) {
    const pad = (hi - lo) * 0.2;
    // A weight never needs a gridline below zero.
    lo = Math.max(lo >= 0 ? 0 : -Infinity, lo - pad);
    hi += pad;
  }
  const step = niceStep(hi - lo, count);
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  const decimals = (String(Math.round(step * 1e6) / 1e6).split('.')[1] ?? '').length;
  return { min, max, ticks, decimals };
}

export const xAt = (index: number, count: number): number =>
  count <= 1 ? 50 : SIDE + (index * (100 - SIDE * 2)) / (count - 1);

export const yAt = (value: number, scale: Scale): number =>
  TOP + (1 - (value - scale.min) / (scale.max - scale.min || 1)) * (100 - TOP);

/** The point under a pointer at `ratio` (0 = left edge, 1 = right edge). */
export function indexAt(ratio: number, count: number): number {
  if (count <= 1) return 0;
  const i = Math.round(((ratio * 100 - SIDE) / (100 - SIDE * 2)) * (count - 1));
  return Math.min(count - 1, Math.max(0, i));
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();
const p = (pt: Pt) => `${f(pt.x)},${f(pt.y)}`;

/**
 * A smooth line through the points that never overshoots them — monotone
 * cubic interpolation (Fritsch–Carlson).
 *
 * An ordinary spline bulges past its points: a day at the limit would be
 * drawn above it, and a run of zeros would dip below the axis. Here each
 * curve stays between its two neighbours, so what the line shows is what
 * was logged.
 */
export function smoothPath(pts: readonly Pt[]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${p(pts[0])}`;
  if (n === 2) return `M${p(pts[0])}L${p(pts[1])}`;

  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1].x - pts[i].x);
    slope.push((pts[i + 1].y - pts[i].y) / (dx[i] || 1));
  }

  const m: number[] = new Array(n);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }

  let d = `M${p(pts[0])}`;
  for (let i = 0; i < n - 1; i++) {
    const third = dx[i] / 3;
    const c1 = { x: pts[i].x + third, y: pts[i].y + m[i] * third };
    const c2 = { x: pts[i + 1].x - third, y: pts[i + 1].y - m[i + 1] * third };
    d += `C${p(c1)} ${p(c2)} ${p(pts[i + 1])}`;
  }
  return d;
}

/** The line closed down to the floor — the shape the fill is drawn in. */
export function areaPath(pts: readonly Pt[], floor = 100): string {
  if (pts.length < 2) return '';
  return `${smoothPath(pts)}L${f(pts[pts.length - 1].x)},${floor}L${f(pts[0].x)},${floor}Z`;
}

export interface Run {
  /** Indexes into the series, consecutive. */
  indexes: number[];
  pts: Pt[];
}

/**
 * Consecutive logged points. A `null` — a day with nothing logged — ends a
 * run, unless `bridge`: a body weight exists on the days it was not measured,
 * so its line runs straight through them as one.
 */
export function runsOf(values: readonly (number | null)[], scale: Scale, bridge = false): Run[] {
  const runs: Run[] = [];
  let current: Run | null = null;
  values.forEach((value, i) => {
    if (value === null) {
      if (!bridge) current = null;
      return;
    }
    if (!current) {
      current = { indexes: [], pts: [] };
      runs.push(current);
    }
    current.indexes.push(i);
    current.pts.push({ x: xAt(i, values.length), y: yAt(value, scale) });
  });
  return runs;
}

/** Where to print the axis dates: every point on a short range, about six on a long one — always the last. */
export function axisIndexes(count: number, max = 6): number[] {
  if (count <= max + 1) return Array.from({ length: count }, (_, i) => i);
  const step = Math.ceil((count - 1) / (max - 1));
  const indexes: number[] = [];
  for (let i = 0; i < count - 1; i += step) indexes.push(i);
  // Drop the one that would crowd the last label.
  if (count - 1 - indexes[indexes.length - 1] < step / 2) indexes.pop();
  indexes.push(count - 1);
  return indexes;
}

/** The newest point any series has — where the chart opens focused. */
export function lastLoggedIndex(series: readonly { values: readonly (number | null)[] }[]): number {
  let last = -1;
  for (const s of series) {
    for (let i = s.values.length - 1; i > last; i--) {
      if (s.values[i] !== null) {
        last = i;
        break;
      }
    }
  }
  return last;
}
