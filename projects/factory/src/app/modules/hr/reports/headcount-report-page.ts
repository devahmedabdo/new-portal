import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { Alert, Btn, Kpi, Loading } from '@space/ui';


import { HrReportsApi } from '../data-access/hr.api';
import { HeadcountReport } from '../data-access/hr.models';
import { nameOf } from './name-of';
import { Chart } from '../../../shared/chart/chart';
import { ChartData } from '../../../shared/chart/chart.models';
import { DecimalPipe } from '@angular/common';

/**
 * Headcount by department (`/hr/reports/headcount`).
 *
 * COUNTS PEOPLE WHO HAVE LEFT, deliberately: "how many left this year" is the
 * question this is usually opened for, and a report that silently dropped them
 * could not answer it. `active` is the current crew; the chart ranks on that,
 * the table carries all five figures.
 *
 * No filters. The department breakdown IS the filter — a report of one
 * department's headcount is one row of this table.
 */
@Component({
  selector: 'app-headcount-report-page',
  templateUrl: './headcount-report-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    LocalizedPipe,
    Kpi,
    Btn,
    Alert,
    Loading,
    Chart,

  ],
  providers: [DecimalPipe ],
})
export class HeadcountReportPage {

  protected readonly report = signal<HeadcountReport | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(HrReportsApi);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Departments ranked by the crew actually working there. */
  /**
   * Headcount per department, largest first.
   *
   * Sorted but NOT truncated — `<app-chart>` folds the tail, so a factory with
   * thirty departments still gets a readable chart whose total matches the
   * table. `null` when there is nothing, which is what the component reads as
   * "say so" rather than drawing an empty frame.
   */
  protected readonly chart = computed<ChartData | null>(() => {
    const rows = [...(this.report()?.rows ?? [])]
      .filter((row) => row.active > 0)
      .sort((a, b) => b.active - a.active);

    if (!rows.length) return null;

    return {
      categories: rows.map((row) =>
        nameOf(
          row.departmentName,
          this.lang.lang(),
          this.transloco.translate('factory.reports.noDepartment'),
        ),
      ),
      series: [
        {
          name: this.transloco.translate('factory.employmentStatus.active'),
          data: rows.map((row) => row.active),
        },
      ],
    };
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .headcount()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.report.set(result);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(this.report() === null);
        },
      });
  }
}
