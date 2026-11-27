import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { ReportLanguage } from '../../report-design.models';
import { DATE_FORMATS, FLAG_COLOUR, LABELS } from '../report-dictionary';
import { ReportTrend, TREND_BOX, TREND_COLOURS } from '../report-trend';

/**
 * One reading's trend, drawn into the `<figure>` it sits on — the sheet's last
 * column, beside the analysis. An attribute component so the figure stays the
 * sheet's own element: its classes, its `data-report-trend` and its place in
 * the cell are the sheet's, and only what is drawn inside it lives here.
 *
 * The geometry comes worked out (`reportTrends`); this only paints it. Colour
 * does one job each and none alone: see `TREND_COLOURS`.
 */
@Component({
  selector: 'figure[labReportTrend]',
  templateUrl: './report-trend-chart.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
})
export class ReportTrendChart {
  readonly trend = input.required<ReportTrend>();
  readonly lang = input.required<ReportLanguage>();

  protected readonly TREND_BOX = TREND_BOX;
  protected readonly TREND_COLOURS = TREND_COLOURS;
  protected readonly labels = computed(() => LABELS[this.lang()]);
  protected readonly dates = computed(() => DATE_FORMATS[this.lang()]);

  /** Today's point wears its flag's colour — the flag column's — a normal one the series'. */
  protected trendPointColour(flag: string): string {
    return FLAG_COLOUR[flag] ?? TREND_COLOURS.series;
  }
}
