import { ChartKind } from './chart.models';

/**
 * The fixed half of a chart's options, one frozen object per kind.
 *
 * ## Frozen, and module-level, on purpose
 *
 * `ng-apexcharts` compares input identities to decide whether it can take its
 * cheap update path. An options fragment rebuilt on every change detection is a
 * new object every time, which forces a full teardown and re-render of the SVG
 * — on every keystroke in a filter box. These are created once, at module load,
 * and handed out by reference for ever.
 *
 * `Object.freeze` is the guard rail rather than the mechanism: ApexCharts
 * mutates options it is given in a few places, and a shared frozen object turns
 * that into a loud error instead of one chart silently changing another's
 * appearance.
 *
 * ## Height is a number of PIXELS, never a percentage
 *
 * ApexCharts resolves `'100%'` against the parent's computed height. Inside a
 * CSS grid with auto rows that is indefinite, which resolves to zero — an
 * invisible chart, no error, and a layout that looks like the data failed to
 * load.
 */

/** The default height every kind starts from. Callers may override in px. */
export const DEFAULT_CHART_HEIGHT = 280;

/** Shared by every kind: no toolbar, the app's font, a short animation. */
const baseChart = (type: 'bar' | 'donut') =>
  Object.freeze({
    type,
    height: DEFAULT_CHART_HEIGHT,
    // The export/zoom toolbar is noise on a dashboard tile, and its download
    // renders a PNG with none of the app's fonts embedded.
    toolbar: { show: false },
    // Inherit the app's Arabic face rather than Apex's default sans.
    fontFamily: 'inherit',
    animations: { enabled: true, speed: 300 },
    // Nothing here is transparent to a screen reader, so keep it out of the
    // tab order; the table beside a chart is the accessible copy.
    parentHeightOffset: 0,
  });

/**
 * Ranked comparison, horizontal.
 *
 * The default because it is what an ERP mostly needs: "which ten things are
 * biggest". Horizontal so a long Arabic category name has room to be read
 * without rotating it 45 degrees.
 */
const BAR = Object.freeze({
  chart: baseChart('bar'),
  plotOptions: Object.freeze({
    bar: {
      horizontal: true,
      barHeight: '55%',
      borderRadius: 4,
      borderRadiusApplication: 'end' as const,
      dataLabels: { position: 'center' as const },
    },
  }),
  legend: Object.freeze({ show: false, position: 'bottom' as const }),
  stroke: Object.freeze({ show: false }),
});

/**
 * Series over a small set of categories, vertical.
 *
 * For anything that reads left-to-right as a progression — output per line,
 * movement value per type. Not for a long ranked list; the labels collide.
 */
const COLUMN = Object.freeze({
  chart: baseChart('bar'),
  plotOptions: Object.freeze({
    bar: {
      horizontal: false,
      columnWidth: '55%',
      borderRadius: 4,
      borderRadiusApplication: 'end' as const,
    },
  }),
  legend: Object.freeze({ show: false, position: 'bottom' as const }),
  stroke: Object.freeze({ show: false }),
});

/**
 * Composition of a whole.
 *
 * Only ever for parts of ONE total — spend by category, stock value by
 * warehouse. Never for comparing unrelated figures, which is the mistake a pie
 * chart exists to encourage.
 */
const DONUT = Object.freeze({
  chart: baseChart('donut'),
  plotOptions: Object.freeze({
    pie: {
      donut: {
        size: '62%',
        labels: { show: false },
      },
    },
  }),
  // A donut is unreadable without one: the slices carry no axis.
  legend: Object.freeze({ show: true, position: 'bottom' as const }),
  stroke: Object.freeze({ show: true, width: 2 }),
});

/*
 * Inferred, not annotated.
 *
 * The three shapes differ — a donut has `plotOptions.pie` where a bar has
 * `plotOptions.bar` — so any hand-written union is either wrong or so loose it
 * stops catching typos. Inference gives the component a precise union it can
 * narrow on `kind`, and every preset still has the four keys the component
 * reads.
 */
export const CHART_PRESETS = Object.freeze({
  bar: BAR,
  column: COLUMN,
  donut: DONUT,
} satisfies Record<ChartKind, unknown>);

/** Grid is stripped on a donut — there is no axis for it to belong to. */
export const GRID_BY_KIND: Readonly<Record<ChartKind, boolean>> = Object.freeze({
  bar: false,
  column: true,
  donut: false,
});
