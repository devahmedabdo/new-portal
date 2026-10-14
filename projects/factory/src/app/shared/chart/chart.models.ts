import { ChartSeriesColor } from './chart-palette.service';

/** The chart shapes this app draws. Deliberately few — see `chart.ts`. */
export type ChartKind = 'bar' | 'column' | 'donut';

/** How the numbers should read to a person. */
export type ChartValueFormat = 'number' | 'currency' | 'percent' | 'duration';

/**
 * Everything that changes when the DATA changes — as ONE object.
 *
 * ## The single-object rule is not tidiness, it is correctness
 *
 * `ng-apexcharts` takes a cheap `updateSeries` path only when `series` is the
 * SOLE changed input; anything else destroys and rebuilds the whole SVG. And it
 * schedules a fresh render per `ngOnChanges` without cancelling the previous
 * one, so two input changes in two change-detection passes race two chart
 * constructions — the second destroying an instance the first is still
 * rendering.
 *
 * Keeping `series` and `categories` in one object means one input changes, in
 * one pass, once. It also removes a subtler trap: a wrapper that "optimised" by
 * holding `categories` stable and swapping only `series` would draw the new
 * bars against the OLD labels, silently and plausibly.
 */
export interface ChartData {
  series: ChartSeries[];
  /**
   * Axis labels, or slice labels on a donut. Same length as each series'
   * `data` — a mismatch is what produces a chart whose bars mean nothing.
   */
  categories: string[];
}

export interface ChartSeries {
  /** Shown in the legend and the tooltip. Already localised by the caller. */
  name: string;
  data: number[];
}

/** What the server sends when a chart arrives ready-made from an endpoint. */
export interface ChartBlock extends ChartData {
  kind: ChartKind;
  unit?: ChartValueFormat;
  /** The server already applied a top-N. The client must not re-sort. */
  truncated?: boolean;
}

/**
 * Collapses a long tail into one "other" slice.
 *
 * Ten screens would otherwise each write their own `.slice(0, 10)` — and each
 * would quietly drop the remainder rather than showing it, so a donut of
 * "spend by category" would stop summing to the total the table beside it
 * reports. Folding the tail keeps the two agreeing.
 *
 * The input is assumed already sorted by the caller or the server. This never
 * re-sorts: a Pareto arrives worst-first for a reason, and re-ordering it here
 * would destroy the one thing that chart is for.
 */
export function foldTail(
  data: ChartData,
  max: number,
  otherLabel: string,
): ChartData {
  const count = data.categories.length;
  if (max <= 0 || count <= max) return data;

  return {
    categories: [...data.categories.slice(0, max), otherLabel],
    series: data.series.map((series) => ({
      name: series.name,
      data: [
        ...series.data.slice(0, max),
        series.data.slice(max).reduce((sum, n) => sum + (Number(n) || 0), 0),
      ],
    })),
  };
}

/** Is there anything to draw? An all-zero series still counts as data. */
export function hasData(data: ChartData | null | undefined): boolean {
  return (
    !!data &&
    data.categories.length > 0 &&
    data.series.length > 0 &&
    data.series.some((series) => series.data.length > 0)
  );
}

/** The palette a chart cycles through, resolved from token names. */
export type ChartPaletteNames = readonly ChartSeriesColor[];
