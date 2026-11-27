import { ReportParameter, ReportTest } from '../report-design.models';

/**
 * A reading's history as a small chart: its earlier values and today's, oldest
 * to newest, over the normal band.
 *
 * Colour does one job each, and none of it alone: the series is one hue
 * (`TREND_COLOURS.series`), the normal band a wash of the "good" green, and
 * today's point wears its FLAG's colour — the same one the report's flag column
 * prints — with the flag letter beside today's value, so a photocopy still says
 * it. Earlier points are smaller than today's; a value outside the range is
 * SEEN outside the band. One series per chart, so no legend.
 */
export interface ReportTrend {
  code: string;
  /** Today's flag — colours today's point and prints its letter. */
  flag: string;
  label: string;
  unit: string;
  /** Oldest first; the last one is today's. */
  points: { date: string | Date | null; value: number; today: boolean; x: number; y: number }[];
  /** The 2px line through them. */
  path: string;
  /** The normal band, when the reading has one, in chart coordinates. */
  band: { y: number; height: number } | null;
  /** The band's limits as numbers at the left edge — what makes the band readable. */
  bandLabels: { text: string; y: number }[];
  /** The scale's ends, padded around the values and the band. */
  min: number;
  max: number;
  today: string;
}

/**
 * The chart's colours, validated with the dataviz palette checker against white
 * and against EACH flag colour today's point may wear (low #1d4ed8, high
 * #b91c1c, critical #6d28d9): worst CVD ΔE 15.6, all above 3:1. Not blue — the
 * report's "low" is blue, and a blue line would read as every point being low.
 */
export const TREND_COLOURS = { series: '#1f9e8f', band: '#0ca30c', bandOpacity: 0.1 } as const;

/**
 * The chart's box, in SVG units. The plot sits inside margins that carry its only
 * text: the band's two limits on the left, a date under each point.
 */
export const TREND_BOX = { width: 170, height: 72, padLeft: 26, padRight: 16, padTop: 6, padBottom: 16 };

/**
 * One chart per reading the analysis marks `showTrend` that has a numeric value
 * today and at least one numeric earlier value. The absolute half of a pair is
 * a reading of its own, with its own mark.
 */
export function reportTrends(test: ReportTest): ReportTrend[] {
  const earlier = test.previous ?? [];
  if (!earlier.length) return [];

  const readings: { code?: string | null; label: string; unit?: string | null; value: string; flag: string; from?: number | null; to?: number | null }[] = [];
  for (const parameter of test.parameters) {
    // Only the readings the analysis chose to chart.
    if (parameter.showTrend) readings.push(asReading(parameter));
    if (parameter.absolute?.showTrend) {
      readings.push({
        code: parameter.absolute.code,
        flag: parameter.absolute.flag,
        label: parameter.absolute.name,
        unit: parameter.absolute.unit,
        value: parameter.absolute.value,
        from: parameter.absolute.normalFrom,
        to: parameter.absolute.normalTo,
      });
    }
  }

  const trends: ReportTrend[] = [];
  for (const reading of readings) {
    const now = numeric(reading.value);
    if (!reading.code || now === null) continue;

    // `previous` is newest first; the chart reads left to right, oldest first.
    const history = [...earlier]
      .reverse()
      .map((visit) => {
        const match = visit.readings.find((r) => r.code === reading.code);
        const value = match ? numeric(match.value) : null;
        return value === null ? null : { date: visit.date, value };
      })
      .filter((point): point is { date: string | Date; value: number } => !!point);
    if (!history.length) continue;

    trends.push(
      layout(
        { code: reading.code, label: reading.label, unit: reading.unit ?? '', today: reading.value, flag: reading.flag },
        [...history.map((p) => ({ ...p, today: false })), { date: null, value: now, today: true }],
        reading.from ?? null,
        reading.to ?? null,
      ),
    );
  }
  return trends;
}

function asReading(parameter: ReportParameter) {
  return {
    code: parameter.code,
    label: parameter.reportKey || parameter.name,
    unit: parameter.unit,
    value: parameter.value,
    flag: parameter.flag,
    from: parameter.normalFrom,
    to: parameter.normalTo,
  };
}

/** A plain number, or null — "< 5", "Positive" and "" are not points on a line. */
function numeric(value: string | null | undefined): number | null {
  const text = String(value ?? '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

function layout(
  head: { code: string; label: string; unit: string; today: string; flag: string },
  points: { date: string | Date | null; value: number; today: boolean }[],
  from: number | null,
  to: number | null,
): ReportTrend {
  const { width, height, padLeft, padRight, padTop, padBottom } = TREND_BOX;
  // The scale covers the values AND the band, so the band is always on it.
  const values = points.map((p) => p.value);
  const lows = [...values, ...(from !== null ? [from] : [])];
  const highs = [...values, ...(to !== null ? [to] : [])];
  let min = Math.min(...lows);
  let max = Math.max(...highs);
  if (min === max) {
    // A flat history still needs a height to be drawn in.
    const room = Math.abs(min) * 0.1 || 1;
    min -= room;
    max += room;
  }

  // Air above and below: a scale that ends exactly at the band's edges fills the
  // box with the band, and it stops reading as a range at all.
  const pad = (max - min) * 0.2;
  min -= pad;
  max += pad;
  const span = max - min;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const x = (i: number) => padLeft + (points.length === 1 ? innerW / 2 : (innerW * i) / (points.length - 1));
  const y = (v: number) => padTop + innerH - ((v - min) / span) * innerH;
  const round = (n: number) => Math.round(n * 10) / 10;

  const placed = points.map((p, i) => ({ ...p, x: round(x(i)), y: round(y(p.value)) }));
  const band =
    from !== null || to !== null
      ? (() => {
          const top = round(y(to ?? max));
          const bottom = round(y(from ?? min));
          return { y: top, height: Math.max(round(bottom - top), 1) };
        })()
      : null;

  // The two limits, at the band's edges. Too close to print both apart: the upper only.
  const bandLabels: { text: string; y: number }[] = [];
  if (to !== null) bandLabels.push({ text: String(to), y: round(y(to)) });
  if (from !== null && (to === null || Math.abs(y(from) - y(to)) >= 9)) {
    bandLabels.push({ text: String(from), y: round(y(from)) });
  }

  return {
    ...head,
    points: placed,
    bandLabels,
    path: placed.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' '),
    band,
    min,
    max,
  };
}
