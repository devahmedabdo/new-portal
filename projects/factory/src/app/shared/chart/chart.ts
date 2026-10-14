import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ChartComponent } from 'ng-apexcharts';
import { Alert, Card, Color } from '@space/ui';

import { ChartPaletteService, ChartSeriesColor } from './chart-palette.service';
import {
  CHART_PRESETS,
  DEFAULT_CHART_HEIGHT,
  GRID_BY_KIND,
} from './chart-presets';
import {
  ChartData,
  ChartKind,
  ChartValueFormat,
  foldTail,
  hasData,
} from './chart.models';

/**
 * Every chart in this app.
 *
 * ## Why it exists
 *
 * Four screens charted before this, each wiring ApexCharts by hand: the same
 * eleven-binding block, the same card chrome, the same colour constant. Two
 * bugs lived in that duplication and shipped —
 *
 * - **axis ink froze at the theme it was built in.** The colour was read once
 *   through `getComputedStyle`, and switching the theme does not reload, so
 *   every chart kept the previous grey.
 * - **RTL was not merely unhandled, it was wrong.** ApexCharts has no RTL
 *   support at all, while this app sets `dir="rtl"` by default — so every
 *   label was anchored by an engine assuming the opposite.
 *
 * Both are fixed here, once, and every chart added from now inherits the fix
 * rather than the bug.
 *
 * ## ONE computed feeds every binding
 *
 * This is the load-bearing decision. `ng-apexcharts` rebuilds the entire SVG
 * unless `series` is the only changed input, and it schedules a fresh render on
 * every `ngOnChanges` **without cancelling the previous one** — so two inputs
 * changing in two passes race two chart constructions, the second destroying an
 * instance the first is still rendering. That is a crash, not a slowdown.
 *
 * So `vm()` produces all of it at once, and `<apx-chart>` lives inside
 * `@if (vm(); as v)` so it is constructed with every input final. One pass, one
 * chart. Fragments that do not depend on data are returned **by reference**
 * from the frozen presets, so their identity never changes.
 *
 * ## `dir="ltr"` on the plot, and no mirroring
 *
 * The SVG's geometry becomes deterministic; Arabic text still shapes
 * right-to-left inside its own run. Reversing a value axis would be a design
 * decision dressed up as a bug fix, so it is not done. Same convention the app
 * already uses for codes and phone numbers.
 *
 * ## There is deliberately no `[options]` input
 *
 * An escape hatch is how eleven bespoke charts come back, one per page, and
 * with them the two bugs above. A screen that needs a shape this does not draw
 * gets a new `kind` here, where everybody inherits it.
 */
@Component({
  selector: 'app-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartComponent, TranslocoDirective, Card, Alert],
  template: `
    <sa-card
      *transloco="let t"
      [title]="title()"
      [description]="description()"
      [title_icon]="titleIcon()"
      [color]="color()"
      [loading]="loading()"
    >
      <ng-content select="[chart-actions]" title-end />

      <!--
        \`min-w-0\` or the SVG's intrinsic width becomes this grid item's
        min-content width: the chart widens its track on first render and never
        shrinks back when the window does.

        \`dir="ltr"\` — see the class note. The card's own title stays RTL.
      -->
      <div dir="ltr" class="min-w-0" [style.min-height.px]="height()">
        @if (vm(); as v) {
          <apx-chart
            [series]="v.series"
            [labels]="v.labels"
            [chart]="v.chart"
            [colors]="v.colors"
            [plotOptions]="v.plotOptions"
            [dataLabels]="v.dataLabels"
            [grid]="v.grid"
            [xaxis]="v.xaxis"
            [yaxis]="v.yaxis"
            [legend]="v.legend"
            [stroke]="v.stroke"
            [tooltip]="v.tooltip"
            (dataPointSelection)="onPoint($any($event))"
          ></apx-chart>
        } @else if (!loading()) {
          <!--
            An empty chart says so. The code this replaces rendered NOTHING —
            the chart silently vanished, leaving the reader to work out whether
            it had failed, was still loading, or had no data.
          -->
          <div class="flex h-full items-center justify-center py-8">
            <sa-alert color="neutral">
              {{ empty() || t('factory.charts.empty') }}
            </sa-alert>
          </div>
        }
      </div>
    </sa-card>
  `,
})
export class Chart {
  /**
   * The data. `null` while it is being fetched, or when there is none.
   *
   * The ONE input that changes at runtime — see the class note on why that
   * matters more than it looks.
   */
  readonly data = input<ChartData | null>(null);

  readonly kind = input<ChartKind>('bar');

  // Forwarded straight to `sa-card`, so a chart is a panel like every other
  // one on the page rather than a bare rectangle.
  readonly title = input<string>('');
  readonly description = input<string>('');
  readonly titleIcon = input<string>('');
  readonly color = input<Color>('' as Color);
  readonly loading = input<boolean>(false);

  /** What to say when there is nothing to draw. Falls back to a generic line. */
  readonly empty = input<string>('');

  /** Pixels. Never a percentage — see `chart-presets.ts`. */
  readonly height = input<number>(DEFAULT_CHART_HEIGHT);

  /**
   * Token NAMES, not hexes, so a re-branded installation charts in its own
   * colours. One entry means one series and no legend.
   */
  readonly palette = input<readonly ChartSeriesColor[]>(['success']);

  readonly valueFormat = input<ChartValueFormat>('number');

  /** Bar and column only. Ignored on a donut, which is already a whole. */
  readonly stacked = input<boolean>(false);

  /** Numbers printed on the marks themselves. */
  readonly showValues = input<boolean>(true);

  /**
   * Longest-N, then everything else folded into one "other".
   *
   * Here rather than in ten callers, each of which would otherwise `.slice()`
   * and silently drop the remainder — so a donut would stop summing to the
   * total the table beside it reports.
   */
  readonly maxCategories = input<number>(10);

  /** The label for that folded remainder. Translated by the caller. */
  readonly otherLabel = input<string>('Other');

  /** A click on a mark. The page decides what that means. */
  readonly pointSelected = output<{
    seriesIndex: number;
    index: number;
    category: string;
  }>();

  private readonly paletteService = inject(ChartPaletteService);
  private readonly decimal = inject(DecimalPipe);

  /**
   * Everything ApexCharts needs, in one object, or `null` when there is
   * nothing to draw.
   *
   * Reading `paletteService.palette()` here is what makes a theme change
   * repaint the charts: it is a signal, so this recomputes — and because every
   * binding comes from this one computed, it happens in a single pass.
   */
  protected readonly vm = computed(() => {
    const raw = this.data();
    if (!hasData(raw)) return null;

    const kind = this.kind();
    const preset = CHART_PRESETS[kind];
    const theme = this.paletteService.palette();
    const data = foldTail(raw!, this.maxCategories(), this.otherLabel());
    const format = this.formatter();

    return {
      series: this.seriesFor(kind, data),
      // Apex reads slice names off `labels` on a donut and off
      // `xaxis.categories` everywhere else. Both come from the SAME object,
      // which is what stops new marks appearing against old labels.
      labels: kind === 'donut' ? data.categories : [],
      chart: { ...preset.chart, height: this.height(), stacked: this.stacked() },
      colors: this.palette().map((name) => theme.series[name]),
      plotOptions: preset.plotOptions,
      legend: {
        ...preset.legend,
        show: preset.legend.show || data.series.length > 1,
        labels: { colors: theme.ink },
      },
      stroke: preset.stroke,
      dataLabels: {
        enabled: this.showValues(),
        style: { colors: ['#ffffff'], fontSize: '12px', fontWeight: 500 },
        formatter: format,
      },
      grid: {
        show: GRID_BY_KIND[kind],
        borderColor: theme.edge,
        padding: { left: 0, right: 0 },
      },
      xaxis:
        kind === 'donut'
          ? {}
          : {
              categories: data.categories,
              // On a horizontal bar the value axis is redundant beside a
              // printed data label; on a column it is the only scale there is.
              labels:
                kind === 'bar'
                  ? { show: false }
                  : { style: { colors: theme.ink, fontFamily: 'inherit' } },
              axisBorder: { show: false },
              axisTicks: { show: false },
            },
      yaxis:
        kind === 'donut'
          ? {}
          : {
              labels: {
                maxWidth: 160,
                style: {
                  colors: theme.ink,
                  fontSize: '12px',
                  fontFamily: 'inherit',
                },
              },
            },
      tooltip: {
        enabled: true,
        // Never set before this, so a dark page drew a white tooltip with
        // white text inside it.
        theme: theme.tooltip,
        y: { formatter: format },
      },
    };
  });

  /** A donut takes a flat `number[]`; everything else takes named series. */
  private seriesFor(kind: ChartKind, data: ChartData) {
    return kind === 'donut'
      ? (data.series[0]?.data ?? [])
      : data.series.map((s) => ({ name: s.name, data: s.data }));
  }

  /**
   * One formatter for the data labels, the axis and the tooltip.
   *
   * Written once because the three disagreeing is exactly how a chart ends up
   * claiming "1200" on the bar and "1,200.00" in the tooltip.
   */
  private formatter(): (value: number) => string {
    const format = this.valueFormat();
    const decimal = this.decimal;

    return (value: number) => {
      const n = Number(value) || 0;
      switch (format) {
        case 'currency':
          return decimal.transform(n, '1.0-0') ?? String(n);
        case 'percent':
          return `${decimal.transform(n, '1.0-1') ?? n}%`;
        case 'duration':
          // Minutes are what the maintenance endpoints speak; hours are what a
          // person reads.
          return `${decimal.transform(n / 60, '1.0-1') ?? n}h`;
        default:
          return decimal.transform(n, '1.0-2') ?? String(n);
      }
    };
  }

  /**
   * Apex hands back indices; the page wants to know what was clicked.
   *
   * The app is ZONELESS, so a handler that only mutated a field would change
   * nothing on screen — whatever a listener does must end in a signal write.
   * Emitting is that, in the parent.
   */
  protected onPoint(context: {
    dataPointIndex?: number;
    seriesIndex?: number;
  }): void {
    const index = context?.dataPointIndex ?? -1;
    const categories = this.data()?.categories ?? [];
    if (index < 0 || index >= categories.length) return;

    this.pointSelected.emit({
      seriesIndex: context?.seriesIndex ?? 0,
      index,
      category: categories[index],
    });
  }
}
